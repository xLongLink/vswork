/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

//! Per-file analysis. Parses one TypeScript module with oxc and extracts the facts the impact
//! graph needs: the module's runtime declarations and their members, a content hash of each that
//! ignores comments, formatting and TypeScript-only syntax, the value-level references between
//! them, the property names they use, and the module's imports, exports and load-time edges.

use std::cell::RefCell;
use std::collections::HashMap;

use oxc_allocator::Allocator;
use oxc_ast::{AstKind, ast::*};
use oxc_parser::{Parser, config::TokensParserConfig};
use oxc_semantic::SemanticBuilder;
use oxc_span::{GetSpan, SourceType, Span};
use oxc_syntax::{
	operator::UnaryOperator,
	scope::ScopeId,
	symbol::{SymbolFlags, SymbolId},
};
use serde::{Deserialize, Serialize, Serializer};

use crate::config::Config;
use crate::worker::Worker;

/// A module specifier: from an import or export, a dynamic import, `require`, or a string literal
/// that looks like a module or file path (a relative path or one starting with a path alias, such
/// as a worker entry point or a fixture folder).
#[derive(Debug, Clone, Serialize)]
pub struct ImportSpec {
	pub specifier: String,
	/// True when the module is not loaded at runtime because only types are used from it.
	pub type_only: bool,
	/// A string literal that may name a repository file or folder from the repository root, such
	/// as a grammar that a test reads. It refers to nothing unless the path exists, and never to
	/// a package.
	pub root: bool,
	/// For the folder that a computed path starts in, such as `vs/.../test/node` in
	/// `` `vs/.../test/node/${name}.txt` ``: the static start and end of the path in that folder
	/// (`""` and `".txt"`). The code reads the data files of the folder that match them.
	pub data: Option<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Imported {
	Named(String),
	Default,
	Namespace,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportBinding {
	pub spec: u32,
	pub imported: Imported,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Ref {
	/// Another declaration (or member) of the same module.
	Local(u32),
	/// An import binding, with the statically accessed member (`binding.member`).
	Import {
		binding: u32,
		member: Option<Box<str>>,
	},
	/// Everything a module exports (dynamic imports, path strings, opaque namespace use).
	All(u32),
	/// A global injected by the test runners (see `injectedGlobals` in the configuration).
	Global(Box<str>),
}

/// What a class extends or implements, when code outside the analysis may call its methods.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum Heritage {
	/// A class or interface that is not analyzed, such as Node.js's `Transform`, the DOM's
	/// `HTMLElement` or an interface of an npm package. Its code calls the class's methods by
	/// names that the analyzed code may never use, such as `_flush` or `connectedCallback`.
	External,
	/// An analyzed superclass, which may itself have such heritage.
	Super(Ref),
	/// A type of an analyzed module, which may come from a package: `IAddon` in
	/// `implements IAddon` when `./types.js` re-exports it from a package, or declares an
	/// interface that extends one.
	Interface { spec: u32, name: String },
}

/// Where a type comes from, for the types that classes implement (see `FileFacts::type_decls`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum TypeOrigin {
	/// A global type, or a type of an npm package or a Node.js module.
	External,
	/// A type of another module: its import specifier and its name in that module.
	Import { spec: u32, name: String },
	/// Another type of this module.
	Local(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum ExportTarget {
	Local(u32),
	Binding(u32),
	ReExport { spec: u32, name: String },
	Namespace(u32),
}

/// A runtime declaration of a module, or a member of one. Index 0 is the module initializer,
/// which holds the statements that run when the module is loaded.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Decl {
	pub key: String,
	#[serde(serialize_with = "serialize_id")]
	pub hash: u64,
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub refs: Vec<Ref>,
	/// The declaration has load-time side effects, so the module initializer depends on it.
	pub pinned: bool,
	/// Members reachable as `X.member` (enum members, object literal properties, namespace
	/// exports, static class members), sorted by name.
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub members: Vec<(Box<str>, u32)>,
	/// Every member declaration, including instance methods.
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub children: Vec<u32>,
	/// For instance methods: the method name (as a name id). Code only reaches the method if
	/// it uses that property name somewhere.
	#[serde(serialize_with = "serialize_id", skip_serializing_if = "is_zero")]
	pub gate: u64,
	/// Property names (as name ids) this declaration accesses: `x.name`, `{ name } = x`, 'name'.
	#[serde(
		serialize_with = "serialize_names",
		skip_serializing_if = "Vec::is_empty"
	)]
	pub uses: Vec<u64>,
	/// For classes: what they extend or implement that may call their methods.
	#[serde(skip_serializing_if = "Vec::is_empty")]
	pub heritage: Vec<Heritage>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct FileFacts {
	pub decls: Vec<Decl>,
	pub specs: Vec<ImportSpec>,
	pub bindings: Vec<ImportBinding>,
	/// Sorted by exported name.
	pub exports: Vec<(String, ExportTarget)>,
	pub stars: Vec<u32>,
	/// Specs loaded when the module is evaluated, in source order.
	pub loads: Vec<u32>,
	/// Number of `test(...)` calls, used as a cost estimate for test files.
	pub tests: u32,
	/// The path segments in the module's strings and template literal parts (as name ids, sorted):
	/// the names of the folders it may compute paths to, such as the `'__snapshots__'` of a
	/// snapshot helper or the `test-cases` of `${dir}${sep}test-cases${sep}${name}`.
	#[serde(serialize_with = "serialize_names")]
	pub path_segments: Vec<u64>,
	/// Loading the module has effects outside of it, such as registering with a registry.
	pub global_effects: bool,
	/// The top-level statements whose relative order affects module evaluation, in source
	/// order: initializer statements and declarations whose load-time code has effects or reads
	/// mutable module state, as (identity, declaration).
	#[serde(serialize_with = "serialize_order")]
	pub order: Vec<(u64, u32)>,
	/// The node of each exported name, so retargeting an export changes its consumers.
	pub export_decls: Vec<(String, u32)>,
	/// The node standing for the `export * from` list, if any.
	pub star_decl: Option<u32>,
	/// The types that the module declares or exports (interfaces, type aliases, classes and
	/// re-exports), with the types they extend, are aliases of or re-export, sorted by name.
	pub type_decls: Vec<(String, Vec<TypeOrigin>)>,
	#[serde(skip_serializing_if = "std::ops::Not::not")]
	pub error: bool,
}

fn is_zero(id: &u64) -> bool {
	*id == 0
}

// Preserve 64-bit name identities across JSON and JavaScript.
fn serialize_id<S: Serializer>(id: &u64, serializer: S) -> Result<S::Ok, S::Error> {
	serializer.collect_str(id)
}

fn serialize_order<S: Serializer>(order: &[(u64, u32)], serializer: S) -> Result<S::Ok, S::Error> {
	serializer.collect_seq(order.iter().map(|(id, node)| (id.to_string(), node)))
}

fn serialize_names<S: Serializer>(ids: &[u64], serializer: S) -> Result<S::Ok, S::Error> {
	serializer.collect_seq(ids.iter().map(u64::to_string))
}

pub fn name_ids<'a>(names: impl Iterator<Item = &'a str>) -> anyhow::Result<Vec<u64>> {
	let names: Vec<_> = names.collect();
	let ids: Vec<u64> = extract(&names, &[])?;
	anyhow::ensure!(ids.len() == names.len(), "incomplete name identities");
	Ok(ids)
}

#[cfg(test)]
pub fn name_id(name: &str) -> u64 {
	name_ids(std::iter::once(name)).unwrap()[0]
}

/// Methods the runtime calls without the name appearing in source. The configuration can add
/// methods that a repository's conventions call this way.
pub const IMPLICIT_METHODS: &[&str] = &[
	"constructor",
	"toString",
	"toJSON",
	"valueOf",
	"then",
	"handleEvent",
	"next",
	"return",
	"throw",
];

#[derive(Serialize)]
enum StatementInfo {
	/// Imports and TypeScript-only statements: no runtime node.
	Skip,
	Init,
	Decl(Vec<String>, bool, Vec<Member>),
	ReExports(Vec<(String, ExportTarget)>),
	/// `export { a, b as c }`: only maps names.
	ExportList,
}

#[derive(Serialize)]
enum Base {
	Symbol(usize),
	Global(String),
	Value,
	Unknown,
}
#[derive(Serialize)]
struct ExpressionRoot(Base, Option<String>, bool, bool);
#[derive(Serialize)]
enum Receiver {
	This,
	Symbol(usize),
}
#[derive(Serialize)]
enum Context {
	Function(bool, bool),
	Decorator,
	Field,
	Guard(String),
}
#[derive(Serialize)]
#[serde(tag = "kind")]
enum Operation {
	Read {
		symbol: usize,
		value: bool,
		argument: bool,
	},
	Call {
		callee: ExpressionRoot,
		name: Option<String>,
		method: Option<String>,
		receiver: Option<ExpressionRoot>,
		member: Option<(Receiver, String)>,

		literal: bool,
		arguments: Vec<Option<ExpressionRoot>>,
	},
	New {
		callee: ExpressionRoot,
		arguments: Vec<Option<ExpressionRoot>>,
	},
	Assign {
		symbol: Option<usize>,
	},
	Write {
		object: ExpressionRoot,
	},
	Private {
		object: ExpressionRoot,
	},
	Delete {
		object: Option<ExpressionRoot>,
	},
	Extends {
		base: ExpressionRoot,
	},
	Tag {
		tag: ExpressionRoot,
	},
	Await,
	Import,
	Decorator,
	StaticBlock,
	OtherWrite,
}

type ValueUse = (u32, Option<Box<str>>);
type LexicalSymbol<'a> = (usize, Option<&'a str>, Option<u32>, Vec<u32>, Vec<ValueUse>);
type DeclarationLayout = (String, Vec<(Box<str>, u32)>, Vec<u32>);

#[derive(Serialize)]
struct ScopeInput<'a> {
	statements: Vec<(u32, u32, StatementInfo)>,
	symbols: Vec<LexicalSymbol<'a>>,
	receivers: Vec<(u32, Option<&'a str>)>,
	local_exports: Vec<(String, String)>,
}

#[derive(Serialize)]
enum MemberKind {
	Enum,
	ImplicitEnum,
	DynamicEnum,
	Object,
	SpreadOrComputed,
	Wrapper(Option<String>),
	Namespace,
	Static,
	StaticField,
	Instance,
}

type Member = (u32, u32, String, MemberKind);

fn js_str(s: &oxc_str::JSStr) -> String {
	s.as_str().map(str::to_owned).unwrap_or_default()
}

fn collect_pattern_names(p: &BindingPattern, out: &mut Vec<String>) {
	match p {
		BindingPattern::BindingIdentifier(id) => out.push(id.name.as_str().to_owned()),
		BindingPattern::ObjectPattern(o) => {
			for prop in &o.properties {
				collect_pattern_names(&prop.value, out);
			}
			if let Some(rest) = &o.rest {
				collect_pattern_names(&rest.argument, out);
			}
		}
		BindingPattern::ArrayPattern(a) => {
			for e in a.elements.iter().flatten() {
				collect_pattern_names(e, out);
			}
			if let Some(rest) = &a.rest {
				collect_pattern_names(&rest.argument, out);
			}
		}
		BindingPattern::AssignmentPattern(a) => collect_pattern_names(&a.left, out),
	}
}

/// Names bound by a declaration that exists at runtime, or `None` for TypeScript-only declarations.
fn runtime_names(decl: &Declaration) -> Option<Vec<String>> {
	match decl {
		Declaration::VariableDeclaration(v) => {
			if v.declare {
				return None;
			}
			let mut names = Vec::new();
			for d in &v.declarations {
				collect_pattern_names(&d.id, &mut names);
			}
			Some(names)
		}
		Declaration::FunctionDeclaration(f) => {
			if f.declare || f.body.is_none() {
				return None;
			}
			f.id.as_ref().map(|id| vec![id.name.as_str().to_owned()])
		}
		Declaration::ClassDeclaration(c) => {
			if c.declare {
				return None;
			}
			c.id.as_ref().map(|id| vec![id.name.as_str().to_owned()])
		}
		Declaration::TSEnumDeclaration(e) => {
			(!e.declare).then(|| vec![e.id.name.as_str().to_owned()])
		}
		Declaration::TSNamespaceDeclaration(n) => {
			(!n.declare).then(|| vec![n.id.name.as_str().to_owned()])
		}
		Declaration::TSImportEqualsDeclaration(i) => {
			(!i.import_kind.is_type()).then(|| vec![i.id.name.as_str().to_owned()])
		}
		_ => None,
	}
}

fn callee_name<'a>(callee: &'a Expression<'_>) -> Option<&'a str> {
	match callee {
		Expression::Identifier(id) => Some(id.name.as_str()),
		Expression::StaticMemberExpression(m) => match &m.object {
			Expression::Identifier(id) => Some(id.name.as_str()),
			_ => None,
		},
		_ => None,
	}
}

fn is_literal(e: &Expression) -> bool {
	match e {
		Expression::NumericLiteral(_)
		| Expression::StringLiteral(_)
		| Expression::BooleanLiteral(_) => true,
		Expression::TemplateLiteral(t) => t.expressions.is_empty(),
		Expression::UnaryExpression(u) => is_literal(&u.argument),
		Expression::BinaryExpression(b) => is_literal(&b.left) && is_literal(&b.right),
		Expression::ParenthesizedExpression(p) => is_literal(&p.expression),
		_ => false,
	}
}

fn object_members(e: &Expression, out: &mut Vec<Member>) {
	let object = match e {
		Expression::ObjectExpression(o) => o,
		Expression::TSAsExpression(x) => return object_members(&x.expression, out),
		Expression::TSSatisfiesExpression(x) => return object_members(&x.expression, out),
		Expression::ParenthesizedExpression(x) => return object_members(&x.expression, out),
		Expression::CallExpression(c) if c.arguments.len() == 1 => {
			let (Some(name), Argument::ObjectExpression(o)) =
				(callee_name(&c.callee), &c.arguments[0])
			else {
				return;
			};
			let method = match &c.callee {
				Expression::StaticMemberExpression(m) => Some(m.property.name.as_str().to_owned()),
				_ => None,
			};
			out.push((
				c.span.start,
				c.span.end,
				name.to_owned(),
				MemberKind::Wrapper(method),
			));
			o
		}
		_ => return,
	};
	for p in &object.properties {
		match p {
			ObjectPropertyKind::ObjectProperty(p) if !p.computed => {
				if let Some(name) = p
					.key
					.static_name()
					.and_then(|n| n.as_str().map(str::to_owned))
				{
					out.push((p.span.start, p.span.end, name, MemberKind::Object));
				}
			}
			_ => out.push((
				p.span().start,
				p.span().end,
				String::new(),
				MemberKind::SpreadOrComputed,
			)),
		}
	}
}

fn class_members(c: &Class, out: &mut Vec<Member>) {
	for element in &c.body.body {
		match element {
			ClassElement::MethodDefinition(m)
				if m.kind != MethodDefinitionKind::Constructor
					&& !m.computed && m.value.body.is_some() =>
			{
				if let Some(name) = m
					.key
					.static_name()
					.and_then(|n| n.as_str().map(str::to_owned))
				{
					let kind = if m.r#static {
						MemberKind::Static
					} else {
						MemberKind::Instance
					};
					out.push((m.span.start, m.span.end, name, kind));
				}
			}
			ClassElement::PropertyDefinition(p) if p.r#static && !p.computed && !p.declare => {
				if let Some(name) = p
					.key
					.static_name()
					.and_then(|n| n.as_str().map(str::to_owned))
				{
					out.push((p.span.start, p.span.end, name, MemberKind::StaticField));
				}
			}
			_ => {}
		}
	}
}

/// Members of a declaration that are tracked as declarations of their own. Everything else in
/// the declaration (class constructors and fields, spreads, computed keys) stays with the parent.
fn member_list(decl: &Declaration) -> Vec<Member> {
	let mut out = Vec::new();
	match decl {
		Declaration::TSEnumDeclaration(e) => {
			for m in &e.body.members {
				let name = match &m.id {
					TSEnumMemberName::Identifier(id) => id.name.as_str().to_owned(),
					TSEnumMemberName::String(s) => js_str(&s.value),
					_ => return Vec::new(),
				};
				let kind = match &m.initializer {
					Some(i) if is_literal(i) => MemberKind::Enum,
					Some(_) => MemberKind::DynamicEnum,
					None => MemberKind::ImplicitEnum,
				};
				out.push((m.span.start, m.span.end, name, kind));
			}
		}
		Declaration::VariableDeclaration(v)
			if v.kind == VariableDeclarationKind::Const && v.declarations.len() == 1 =>
		{
			let d = &v.declarations[0];
			if let (BindingPattern::BindingIdentifier(_), Some(init)) = (&d.id, &d.init) {
				object_members(init, &mut out);
			}
		}
		Declaration::TSNamespaceDeclaration(n) => {
			if let TSNamespaceDeclarationBody::TSModuleBlock(block) = &n.body {
				for s in &block.body {
					if let Statement::ExportDeclaration(d) = s {
						if let Some(names) = runtime_names(&d.declaration) {
							if names.len() == 1 {
								out.push((
									s.span().start,
									s.span().end,
									names[0].clone(),
									MemberKind::Namespace,
								));
							}
						}
					}
				}
			}
		}
		Declaration::ClassDeclaration(c) => class_members(c, &mut out),
		_ => {}
	}
	out
}

fn looks_like_path(s: &str, config: &Config) -> bool {
	s.len() > 3
		&& s.len() < 240
		&& (s.starts_with("./") || s.starts_with("../") || config.has_alias(s))
		&& !s
			.bytes()
			.any(|b| b.is_ascii_whitespace() || b == b'*' || b == b'$' || b == b'{')
}

/// Strings that may name a repository file or folder from the repository root, such as
/// `'extensions/json/syntaxes/JSON.tmLanguage.json'`. The linker keeps those that exist.
fn may_name_repository_path(s: &str) -> bool {
	s.len() > 3
		&& s.len() < 240
		&& s.contains('/')
		&& !s.starts_with(['/', '.', ' '])
		&& !s.ends_with(['/', ' '])
		&& !s.contains("//")
		&& !s.bytes().any(|b| {
			b < b' '
				|| matches!(
					b,
					b'*' | b'$'
						| b'{' | b'}' | b':'
						| b'?' | b'#' | b'|'
						| b'<' | b'>' | b'"'
						| b'\\'
				)
		})
}

/// Adds the path segments of a string, such as `__snapshots__`.
fn add_path_segments(s: &str, out: &mut Vec<String>) {
	for segment in s.split(['/', '\\']) {
		if !segment.is_empty()
			&& segment.len() <= 100
			&& segment
				.bytes()
				.all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'@'))
		{
			out.push(segment.to_owned());
		}
	}
}

fn is_identifier_like(s: &str) -> bool {
	let mut chars = s.chars();
	chars
		.next()
		.is_some_and(|c| c.is_ascii_alphabetic() || c == '_' || c == '$')
		&& chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
		&& s.len() < 80
}

fn fatal_module(hash: u64) -> FileFacts {
	FileFacts {
		error: true,
		global_effects: true,
		decls: vec![Decl {
			key: "<init>".into(),
			hash,
			..Decl::default()
		}],
		..FileFacts::default()
	}
}

/// On a fatal parse error the whole file becomes a single initializer.
pub fn analyze(path: &str, source: &str, config: &Config) -> anyhow::Result<FileFacts> {
	let allocator = Allocator::default();
	let source_type = SourceType::from_path(path).unwrap_or_else(|_| SourceType::ts());
	let ret = Parser::new(&allocator, source, source_type)
		.with_config(TokensParserConfig)
		.parse();
	let mut facts = FileFacts::default();
	if ret.fatal_error {
		return Ok(fatal_module(extract((), source.as_bytes())?));
	}
	let program = &ret.program;
	let semantic = SemanticBuilder::new()
		.with_build_nodes(true)
		.build(program)
		.semantic;
	let nodes = semantic.nodes();
	let scoping = semantic.scoping();

	let body = &program.body;
	let mut statements = Vec::with_capacity(body.len());
	let push_spec = |facts: &mut FileFacts, specifier: String, type_only: bool| -> u32 {
		facts.specs.push(ImportSpec {
			specifier,
			type_only,
			root: false,
			data: None,
		});
		(facts.specs.len() - 1) as u32
	};

	let mut binding_by_symbol: HashMap<SymbolId, u32> = HashMap::new();
	// The specifier and imported name of every imported symbol, including types, which classes can
	// implement, by symbol and by local name.
	let mut import_specs: HashMap<SymbolId, (u32, Imported)> = HashMap::new();
	let mut import_names: HashMap<String, (u32, Imported)> = HashMap::new();
	// `export { name as exported } from 'specifier'`, including types, as (exported, spec, name).
	let mut re_exports: Vec<(String, u32, String)> = Vec::new();
	// Import declarations whose load depends on whether any binding is used as a value.
	let mut pending_imports: Vec<(u32, Vec<u32>)> = Vec::new();
	let mut local_exports: Vec<(String, String)> = Vec::new();
	let mut namespace_scopes: Vec<ScopeId> = Vec::new();

	for stmt in body {
		let info = match stmt {
			Statement::ImportDeclaration(d) => {
				let type_only = d.import_kind.is_type();
				let spec = push_spec(&mut facts, js_str(&d.source.value), type_only);
				match &d.specifiers {
					Some(list) if !list.is_empty() => {
						let mut bindings = Vec::new();
						for s in list {
							let (imported, local, is_type) = match s {
								ImportDeclarationSpecifier::ImportSpecifier(s) => (
									Imported::Named(s.imported.name().as_str().to_owned()),
									&s.local,
									s.import_kind.is_type(),
								),
								ImportDeclarationSpecifier::ImportDefaultSpecifier(s) => {
									(Imported::Default, &s.local, false)
								}
								ImportDeclarationSpecifier::ImportNamespaceSpecifier(s) => {
									(Imported::Namespace, &s.local, false)
								}
							};
							if let Some(sym) = local.symbol_id.get() {
								import_specs.insert(sym, (spec, imported.clone()));
							}
							import_names
								.insert(local.name.as_str().to_owned(), (spec, imported.clone()));
							if type_only || is_type {
								continue;
							}
							let b = facts.bindings.len() as u32;
							facts.bindings.push(ImportBinding { spec, imported });
							if let Some(sym) = local.symbol_id.get() {
								binding_by_symbol.insert(sym, b);
							}
							bindings.push(b);
						}
						pending_imports.push((spec, bindings));
					}
					_ => {
						if !type_only {
							facts.loads.push(spec);
						}
					}
				}
				StatementInfo::Skip
			}
			Statement::ExportNamedDeclaration(d) => {
				if !d.export_kind.is_type() {
					for s in &d.specifiers {
						if !s.export_kind.is_type() {
							local_exports.push((
								s.exported.name().as_str().to_owned(),
								s.local.name().as_str().to_owned(),
							));
						}
					}
				}
				StatementInfo::ExportList
			}
			Statement::ExportFromDeclaration(d) => {
				let mut exports = Vec::new();
				let type_only = d.export_kind.is_type();
				let spec = push_spec(&mut facts, js_str(&d.source.value), type_only);
				for s in &d.specifiers {
					re_exports.push((
						s.exported.name().as_str().to_owned(),
						spec,
						s.local.name().as_str().to_owned(),
					));
				}
				if !type_only {
					facts.loads.push(spec);
					for s in &d.specifiers {
						if !s.export_kind.is_type() {
							exports.push((
								s.exported.name().as_str().to_owned(),
								ExportTarget::ReExport {
									spec,
									name: s.local.name().as_str().to_owned(),
								},
							));
						}
					}
				}
				StatementInfo::ReExports(exports)
			}
			Statement::ExportAllDeclaration(d) => {
				let mut exports = Vec::new();
				let type_only = d.export_kind.is_type();
				let spec = push_spec(&mut facts, js_str(&d.source.value), type_only);
				if !type_only {
					facts.loads.push(spec);
					match &d.exported {
						Some(name) => exports.push((
							name.name().as_str().to_owned(),
							ExportTarget::Namespace(spec),
						)),
						None => facts.stars.push(spec),
					}
				}
				StatementInfo::ReExports(exports)
			}
			Statement::ExportDefaultDeclaration(d) => {
				let runtime = match &d.declaration {
					ExportDefaultDeclarationKind::FunctionDeclaration(f) => f.body.is_some(),
					ExportDefaultDeclarationKind::TSInterfaceDeclaration(_) => false,
					_ => true,
				};
				if runtime {
					let mut members = Vec::new();
					if let ExportDefaultDeclarationKind::ClassDeclaration(c) = &d.declaration {
						class_members(c, &mut members);
					}
					StatementInfo::Decl(vec!["default".into()], true, members)
				} else {
					StatementInfo::Skip
				}
			}
			_ => {
				let decl = match stmt {
					Statement::ExportDeclaration(d) => Some(&d.declaration),
					_ => stmt.as_declaration(),
				};
				match decl {
					Some(decl) => {
						if let Some(names) = runtime_names(decl) {
							if let Declaration::TSNamespaceDeclaration(n) = decl
								&& let Some(scope) = n.scope_id.get()
							{
								namespace_scopes.push(scope);
							}
							StatementInfo::Decl(
								names,
								matches!(stmt, Statement::ExportDeclaration(_)),
								member_list(decl),
							)
						} else {
							StatementInfo::Skip
						}
					}
					None => StatementInfo::Init,
				}
			}
		};
		statements.push((stmt.span().start, stmt.span().end, info));
	}

	let mut symbols = Vec::new();
	let mut tracked = vec![false; scoping.symbols_len()];
	let mut ids = Vec::new();
	let root = scoping.root_scope_id();
	for scope in std::iter::once(root).chain(namespace_scopes) {
		for sym in scoping.iter_bindings_in(scope) {
			let name = (scope == root).then(|| scoping.symbol_name(sym));
			let binding = binding_by_symbol.get(&sym).copied();
			let declarations = std::iter::once(scoping.symbol_span(sym))
				.chain(scoping.symbol_redeclarations(sym).iter().map(|r| r.span))
				.map(|span| span.start)
				.collect();
			let mut references = Vec::new();
			for &rid in scoping.get_resolved_reference_ids(sym) {
				let reference = scoping.get_reference(rid);
				if !reference.flags().is_value() {
					continue;
				}
				let node_id = reference.node_id();
				let span = nodes.get_node(node_id).kind().span();
				let member: Option<Box<str>> = match nodes.parent_kind(node_id) {
					AstKind::StaticMemberExpression(m) if m.object.span() == span => {
						Some(m.property.name.as_str().into())
					}
					AstKind::ComputedMemberExpression(m) if m.object.span() == span => {
						match &m.expression {
							Expression::StringLiteral(s) => Some(js_str(&s.value).into_boxed_str()),
							_ => None,
						}
					}
					_ => None,
				};
				references.push((span.start, member));
			}
			if binding.is_none() {
				tracked[sym.index()] = true;
				ids.push(sym);
			}
			symbols.push((sym.index(), name, binding, declarations, references));
		}
	}
	let mut receivers = Vec::new();
	for node in nodes.iter() {
		let span = match node.kind() {
			AstKind::ThisExpression(t) => t.span,
			AstKind::Super(s) => s.span,
			_ => continue,
		};
		let property = match (node.kind(), nodes.parent_kind(node.id())) {
			(AstKind::ThisExpression(_), AstKind::StaticMemberExpression(m))
				if m.object.span() == span =>
			{
				Some(m.property.name.as_str())
			}
			_ => None,
		};
		receivers.push((span.start, property));
	}
	let scope = ScopeInput {
		statements,
		symbols,
		receivers,
		local_exports,
	};
	// `if (DEBUG_FLAG)` blocks guarded by a top-level `const DEBUG_FLAG = false` never run.
	let false_consts: Vec<&str> = body
		.iter()
		.filter_map(|s| match s {
			Statement::VariableDeclaration(v) if v.kind == VariableDeclarationKind::Const => {
				Some(v)
			}
			_ => None,
		})
		.flat_map(|v| v.declarations.iter())
		.filter_map(|d| match (&d.id, &d.init) {
			(BindingPattern::BindingIdentifier(id), Some(Expression::BooleanLiteral(b)))
				if !b.value =>
			{
				Some(id.name.as_str())
			}
			_ => None,
		})
		.collect();

	// A function expression that is called right away, such as `(() => { ... })()`.
	let is_iife = |function: oxc_syntax::node::NodeId| -> bool {
		let span = nodes.get_node(function).kind().span();
		let mut up = nodes.parent_id(function);
		loop {
			match nodes.get_node(up).kind() {
				AstKind::ParenthesizedExpression(_) => up = nodes.parent_id(up),
				AstKind::CallExpression(c) => {
					return c.callee.get_inner_expression().span() == span;
				}
				_ => return false,
			}
		}
	};

	// One pass over all nodes: TypeScript-only spans to leave out of the hashes, load-time side
	// effects, property name uses, dynamic imports, path strings, injected globals and test counts.
	// Node ids are assigned in traversal order, so a parent is always visited before its children.
	let mut excluded: Vec<Span> = Vec::new();
	let mut contexts = Vec::new();
	let mut context = vec![0; nodes.len()];
	let mut operations = Vec::new();
	let mut segments = Vec::new();
	let mut path_strings: Vec<(u32, String)> = Vec::new();
	let mut root_paths: Vec<(u32, String)> = Vec::new();
	// Computed paths, as (position, folder, from the repository root, static start and end of the
	// path in the folder).
	let mut data_folders: Vec<(u32, String, bool, String, String)> = Vec::new();
	let mut dynamic: Vec<(u32, String)> = Vec::new();
	let mut globals: Vec<(u32, String)> = Vec::new();
	let mut uses: Vec<(u32, String)> = Vec::new();
	let is_mutable = |sym: SymbolId| {
		let flags = scoping.symbol_flags(sym);
		flags.contains(SymbolFlags::FunctionScopedVariable)
			|| (flags.contains(SymbolFlags::BlockScopedVariable)
				&& !flags.contains(SymbolFlags::ConstVariable))
	};
	let symbol_of = |id: &IdentifierReference| {
		id.reference_id
			.get()
			.and_then(|r| scoping.get_reference(r).symbol_id())
	};
	let computed_key = |e: &Expression| match e {
		Expression::StringLiteral(s) => Some(js_str(&s.value)),
		_ => None,
	};
	// Extract the lexical base and the property nearest it for nested accesses.
	let access = |e: &Expression, mut property: Option<String>| {
		let mut cur = e;
		let mut indirect = false;
		let base = loop {
			match cur {
				Expression::StaticMemberExpression(m) => {
					property = Some(m.property.name.as_str().to_owned());
					cur = &m.object;
				}
				Expression::ComputedMemberExpression(m) => {
					property = computed_key(&m.expression);
					cur = &m.object;
				}
				Expression::PrivateFieldExpression(m) => {
					property = None;
					indirect = true;
					cur = &m.object;
				}
				Expression::CallExpression(c) => {
					property = None;
					indirect = true;
					cur = &c.callee;
				}
				Expression::ParenthesizedExpression(p) => cur = &p.expression,
				Expression::TSAsExpression(x) => cur = &x.expression,
				Expression::TSSatisfiesExpression(x) => cur = &x.expression,
				Expression::TSNonNullExpression(x) => cur = &x.expression,
				Expression::Identifier(id) => {
					break symbol_of(id).map_or_else(
						|| Base::Global(id.name.as_str().to_owned()),
						|s| Base::Symbol(s.index()),
					);
				}
				Expression::ArrowFunctionExpression(_)
				| Expression::FunctionExpression(_)
				| Expression::ThisExpression(_)
				| Expression::ArrayExpression(_)
				| Expression::ObjectExpression(_)
				| Expression::NewExpression(_)
				| Expression::StringLiteral(_)
				| Expression::TemplateLiteral(_)
				| Expression::NumericLiteral(_)
				| Expression::RegExpLiteral(_) => break Base::Value,
				_ => break Base::Unknown,
			}
		};
		ExpressionRoot(
			base,
			property,
			matches!(e, Expression::Identifier(_)),
			indirect,
		)
	};
	let root_of = |e: &Expression| access(e, None);
	let arguments = |args: &[Argument]| {
		args.iter()
			.map(|a| a.as_expression().map(root_of))
			.collect()
	};
	let is_function = |sym: SymbolId| {
		scoping.symbol_flags(sym).contains(SymbolFlags::Function)
			|| matches!(nodes.get_node(scoping.symbol_declaration(sym)).kind(),
			AstKind::VariableDeclarator(v) if matches!(
				v.init.as_ref().map(|e| e.get_inner_expression()),
				Some(Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_))
			))
	};
	let variables = ids
		.iter()
		.map(|&sym| {
			(
				sym.index(),
				scoping.symbol_flags(sym).intersects(SymbolFlags::Variable),
				is_mutable(sym),
				is_function(sym),
			)
		})
		.collect();
	for node in nodes.iter() {
		let id = node.id();
		let kind = node.kind();
		if id.index() != 0 {
			let parent = nodes.parent_id(id);
			let inherited = context[parent.index()];
			let boundary = match (nodes.get_node(parent).kind(), kind) {
				(AstKind::Class(_), _) => None,
				(_, AstKind::Decorator(_)) => Some(Context::Decorator),
				(AstKind::Function(_) | AstKind::ArrowFunctionExpression(_), _) => {
					Some(Context::Function(
						is_iife(parent),
						matches!(
							nodes.parent_kind(parent),
							AstKind::CallExpression(_) | AstKind::NewExpression(_)
						),
					))
				}
				(AstKind::PropertyDefinition(p), _)
					if !p.r#static && kind.span().start >= p.key.span().end =>
				{
					Some(Context::Field)
				}
				(AstKind::AccessorProperty(p), _)
					if !p.r#static && kind.span().start >= p.key.span().end =>
				{
					Some(Context::Field)
				}
				(AstKind::IfStatement(i), _)
					if kind.span().start >= i.test.span().end
						&& i.alternate
							.as_ref()
							.is_none_or(|a| kind.span().start < a.span().start) =>
				{
					match &i.test {
						Expression::Identifier(t) => {
							Some(Context::Guard(t.name.as_str().to_owned()))
						}
						_ => None,
					}
				}
				_ => None,
			};
			context[id.index()] = if let Some(boundary) = boundary {
				contexts.push((inherited, boundary));
				contexts.len()
			} else {
				inherited
			};
		}
		match kind {
			AstKind::TSTypeAnnotation(_)
			| AstKind::TSTypeParameterDeclaration(_)
			| AstKind::TSTypeParameterInstantiation(_)
			| AstKind::TSInterfaceDeclaration(_)
			| AstKind::TSTypeAliasDeclaration(_)
			| AstKind::TSClassImplements(_)
			| AstKind::TSIndexSignature(_)
			| AstKind::TSThisParameter(_)
			| AstKind::TSExternalModuleDeclaration(_)
			| AstKind::TSGlobalDeclaration(_) => excluded.push(kind.span()),
			AstKind::TSAsExpression(e) => {
				excluded.push(Span::new(e.expression.span().end, e.span.end))
			}
			AstKind::TSSatisfiesExpression(e) => {
				excluded.push(Span::new(e.expression.span().end, e.span.end))
			}
			AstKind::TSNonNullExpression(e) => {
				excluded.push(Span::new(e.expression.span().end, e.span.end))
			}
			AstKind::TSTypeAssertion(e) => {
				excluded.push(Span::new(e.span.start, e.expression.span().start))
			}
			AstKind::Function(f) if f.body.is_none() || f.declare => excluded.push(f.span),
			AstKind::MethodDefinition(m) if m.value.body.is_none() => excluded.push(m.span),
			AstKind::PropertyDefinition(p)
				if p.declare
					|| p.r#type == PropertyDefinitionType::TSAbstractPropertyDefinition =>
			{
				excluded.push(p.span)
			}
			AstKind::VariableDeclaration(v) if v.declare => excluded.push(v.span),
			AstKind::TSEnumDeclaration(e) if e.declare => excluded.push(e.span),
			AstKind::TSNamespaceDeclaration(n) if n.declare => excluded.push(n.span),
			_ => {}
		}
		match kind {
			AstKind::ImportExpression(e) => {
				if let Expression::StringLiteral(s) = &e.source {
					dynamic.push((e.span.start, js_str(&s.value)));
				}
			}
			AstKind::CallExpression(c) => {
				let callee = match c.callee.get_inner_expression() {
					Expression::Identifier(id) => Some((id.name.as_str(), true)),
					Expression::StaticMemberExpression(m) => {
						Some((m.property.name.as_str(), false))
					}
					_ => None,
				};
				if let Some((name, direct)) = callee {
					if direct && (name == "test" || name == "it") {
						facts.tests += 1;
					} else if (direct && name == "require") || config.is_module_loader(name) {
						if let Some(Argument::StringLiteral(s)) = c.arguments.first() {
							dynamic.push((c.span.start, js_str(&s.value)));
						}
					}
				}
			}
			AstKind::StaticMemberExpression(m) => {
				let name = m.property.name.as_str();
				uses.push((m.span.start, name.to_owned()));
				if config.is_injected_global(name) {
					if let Expression::Identifier(o) = m.object.get_inner_expression() {
						if matches!(o.name.as_str(), "globalThis" | "self" | "window") {
							globals.push((m.span.start, name.to_owned()));
						}
					}
				}
			}
			AstKind::BindingProperty(p) if !p.computed => {
				if let Some(n) = p
					.key
					.static_name()
					.and_then(|n| n.as_str().map(str::to_owned))
				{
					uses.push((p.span.start, n));
				}
			}
			AstKind::AssignmentTargetPropertyIdentifier(p) => {
				uses.push((p.span.start, p.binding.name.as_str().to_owned()))
			}
			AstKind::AssignmentTargetPropertyProperty(p) if !p.computed => {
				if let Some(n) = p
					.name
					.static_name()
					.and_then(|n| n.as_str().map(str::to_owned))
				{
					uses.push((p.span.start, n));
				}
			}
			AstKind::StringLiteral(_) | AstKind::TemplateLiteral(_) => {
				match kind {
					AstKind::StringLiteral(s) => {
						add_path_segments(&js_str(&s.value), &mut segments)
					}
					AstKind::TemplateLiteral(t) => {
						let cooked = |i: usize| t.quasis[i].value.cooked.as_ref().map(js_str);
						if let (false, Some(prefix), Some(end)) = (
							t.expressions.is_empty(),
							cooked(0),
							cooked(t.quasis.len() - 1),
						) {
							if let Some((folder, start)) = prefix.rsplit_once('/') {
								let relative = folder == "."
									|| folder == ".." || folder.starts_with("./")
									|| folder.starts_with("../");
								let alias = config.has_alias(&format!("{folder}/"));
								let root = !relative && !alias && may_name_repository_path(folder);
								if relative || alias || root {
									data_folders.push((
										t.span.start,
										folder.to_owned(),
										root,
										start.to_owned(),
										end,
									));
								}
							}
						}
						for q in &t.quasis {
							match &q.value.cooked {
								Some(cooked) => add_path_segments(&js_str(cooked), &mut segments),
								None => add_path_segments(q.value.raw.as_str(), &mut segments),
							}
						}
					}
					_ => {}
				}
				let (pos, value) = match kind {
					AstKind::StringLiteral(s) => (s.span.start, js_str(&s.value)),
					AstKind::TemplateLiteral(t) if t.expressions.is_empty() => (
						t.span.start,
						t.quasis[0]
							.value
							.cooked
							.as_ref()
							.map(js_str)
							.unwrap_or_default(),
					),
					_ => (0, String::new()),
				};
				if matches!(kind, AstKind::StringLiteral(_)) && is_identifier_like(&value) {
					uses.push((pos, value.clone()));
				}
				let module_specifier = matches!(
					nodes.parent_kind(id),
					AstKind::ImportDeclaration(_)
						| AstKind::ExportAllDeclaration(_)
						| AstKind::ExportFromDeclaration(_)
						| AstKind::ImportExpression(_)
				);
				if module_specifier {
				} else if looks_like_path(&value, config) {
					path_strings.push((pos, value));
				} else if may_name_repository_path(&value) {
					root_paths.push((pos, value));
				}
			}
			_ => {}
		}
		let op = match kind {
			AstKind::IdentifierReference(r) => {
				let Some(sym) = symbol_of(r).filter(|s| tracked[s.index()]) else {
					continue;
				};
				let value = r
					.reference_id
					.get()
					.is_some_and(|rid| scoping.get_reference(rid).flags().is_value());
				let argument = match nodes.parent_kind(id) {
					AstKind::CallExpression(c) => c.callee.span() != r.span,
					AstKind::NewExpression(n) => n.callee.span() != r.span,
					_ => false,
				};
				Operation::Read {
					symbol: sym.index(),
					value,
					argument,
				}
			}
			AstKind::CallExpression(c) => {
				let (method, receiver) = match &c.callee {
					Expression::StaticMemberExpression(m) => (
						Some(m.property.name.as_str().to_owned()),
						Some(root_of(&m.object)),
					),
					_ => (None, None),
				};
				let member = match c.callee.get_inner_expression() {
					Expression::StaticMemberExpression(m) => {
						match m.object.get_inner_expression() {
							Expression::ThisExpression(_) => Some(Receiver::This),
							Expression::Identifier(id) => {
								symbol_of(id).map(|sym| Receiver::Symbol(sym.index()))
							}
							_ => None,
						}
						.map(|r| (r, m.property.name.as_str().to_owned()))
					}
					_ => None,
				};
				Operation::Call {
					callee: root_of(&c.callee),
					name: callee_name(&c.callee).map(str::to_owned),
					method,
					receiver,
					member,

					literal: matches!(
						c.arguments
							.first()
							.and_then(|a| a.as_expression())
							.map(|e| e.get_inner_expression()),
						Some(Expression::ObjectExpression(_) | Expression::ArrayExpression(_))
					),
					arguments: arguments(&c.arguments),
				}
			}
			AstKind::NewExpression(n) => Operation::New {
				callee: root_of(&n.callee),
				arguments: arguments(&n.arguments),
			},
			AstKind::AssignmentExpression(a) => match &a.left {
				AssignmentTarget::AssignmentTargetIdentifier(t) => Operation::Assign {
					symbol: symbol_of(t).map(|s| s.index()),
				},
				AssignmentTarget::StaticMemberExpression(m) => Operation::Write {
					object: access(&m.object, Some(m.property.name.as_str().to_owned())),
				},
				AssignmentTarget::ComputedMemberExpression(m) => Operation::Write {
					object: access(&m.object, computed_key(&m.expression)),
				},
				AssignmentTarget::PrivateFieldExpression(m) => Operation::Private {
					object: root_of(&m.object),
				},
				_ => Operation::OtherWrite,
			},
			AstKind::UpdateExpression(u) => match &u.argument {
				SimpleAssignmentTarget::AssignmentTargetIdentifier(t) => Operation::Assign {
					symbol: symbol_of(t).map(|s| s.index()),
				},
				SimpleAssignmentTarget::StaticMemberExpression(m) => Operation::Write {
					object: access(&m.object, Some(m.property.name.as_str().to_owned())),
				},
				SimpleAssignmentTarget::ComputedMemberExpression(m) => Operation::Write {
					object: access(&m.object, computed_key(&m.expression)),
				},
				_ => Operation::OtherWrite,
			},
			AstKind::UnaryExpression(u) if u.operator == UnaryOperator::Delete => {
				Operation::Delete {
					object: matches!(
						&u.argument,
						Expression::StaticMemberExpression(_)
							| Expression::ComputedMemberExpression(_)
					)
					.then(|| root_of(&u.argument)),
				}
			}
			AstKind::Class(c) => {
				let Some(h) = &c.heritage else { continue };
				Operation::Extends {
					base: root_of(&h.expression),
				}
			}
			AstKind::TaggedTemplateExpression(t) => Operation::Tag {
				tag: root_of(&t.tag),
			},
			AstKind::AwaitExpression(_) => Operation::Await,
			AstKind::ImportExpression(_) => Operation::Import,
			AstKind::Decorator(_) => Operation::Decorator,
			AstKind::StaticBlock(_) => Operation::StaticBlock,
			_ => continue,
		};
		let span = kind.span();
		operations.push((span.start, span.end, context[id.index()], op));
	}
	excluded.sort_unstable_by_key(|s| (s.start, s.end));
	let mut merged: Vec<Span> = Vec::with_capacity(excluded.len());
	for s in excluded {
		match merged.last_mut() {
			Some(last) if s.start <= last.end => last.end = last.end.max(s.end),
			_ => merged.push(s),
		}
	}
	let is_excluded = |pos: u32| -> bool {
		let i = merged.partition_point(|s| s.start <= pos);
		i > 0 && pos < merged[i - 1].end
	};

	let mut paths = Vec::new();
	for (pos, specifier) in dynamic.into_iter().chain(path_strings) {
		paths.push((pos, specifier, false, None));
	}
	for (pos, specifier) in root_paths {
		paths.push((pos, specifier, true, None));
	}
	for (pos, folder, root, start, end) in data_folders {
		paths.push((pos, folder, root, Some((start, end))));
	}
	paths.retain(|(pos, ..)| !is_excluded(*pos));
	uses.retain(|(pos, _)| !is_excluded(*pos));
	let imported_origin = |spec: u32, imported: &Imported, member: Option<&str>| match imported {
		Imported::Named(n) => TypeOrigin::Import {
			spec,
			name: n.clone(),
		},
		Imported::Default => TypeOrigin::Import {
			spec,
			name: "default".to_owned(),
		},
		Imported::Namespace => match member {
			Some(m) => TypeOrigin::Import {
				spec,
				name: m.to_owned(),
			},
			None => TypeOrigin::External,
		},
	};
	let origin_of = |id: &IdentifierReference, member: Option<&str>| match symbol_of(id) {
		None => TypeOrigin::External,
		Some(sym) => match import_specs.get(&sym) {
			Some((spec, imported)) => imported_origin(*spec, imported, member),
			None => TypeOrigin::Local(id.name.as_str().to_owned()),
		},
	};
	let type_origin = |name: &TSTypeName| match name {
		TSTypeName::IdentifierReference(id) => Some(origin_of(id, None)),
		TSTypeName::QualifiedName(q) => match &q.left {
			TSTypeName::IdentifierReference(id) => Some(origin_of(id, Some(q.right.name.as_str()))),
			_ => None,
		},
		TSTypeName::ThisExpression(_) => None,
	};
	fn alias_targets<'b, 'a>(t: &'b TSType<'a>, out: &mut Vec<&'b TSTypeName<'a>>) {
		match t {
			TSType::TSTypeReference(r) => out.push(&r.type_name),
			TSType::TSIntersectionType(i) => i.types.iter().for_each(|x| alias_targets(x, out)),
			TSType::TSParenthesizedType(p) => alias_targets(&p.type_annotation, out),
			_ => {}
		}
	}
	let mut type_decls: Vec<(String, Vec<TypeOrigin>)> = Vec::new();
	for stmt in body.iter() {
		let decl = match stmt {
			Statement::ExportDeclaration(d) => Some(&d.declaration),
			_ => stmt.as_declaration(),
		};
		match decl {
			Some(Declaration::TSInterfaceDeclaration(i)) => type_decls.push((
				i.id.name.as_str().to_owned(),
				i.extends
					.iter()
					.filter_map(|h| type_origin(&h.type_name))
					.collect(),
			)),
			Some(Declaration::TSTypeAliasDeclaration(a)) => {
				let mut names = Vec::new();
				alias_targets(&a.type_annotation, &mut names);
				type_decls.push((
					a.id.name.as_str().to_owned(),
					names.into_iter().filter_map(type_origin).collect(),
				));
			}
			Some(Declaration::ClassDeclaration(c)) => {
				if let Some(id) = &c.id {
					let extends = c.heritage.as_ref().and_then(|h| {
						match h.expression.get_inner_expression() {
							Expression::Identifier(id) => Some(origin_of(id, None)),
							_ => None,
						}
					});
					type_decls.push((
						id.name.as_str().to_owned(),
						c.implements
							.iter()
							.filter_map(|i| type_origin(&i.expression))
							.chain(extends)
							.collect(),
					));
				}
			}
			_ => {}
		}
		if let Statement::ExportNamedDeclaration(d) = stmt {
			for s in &d.specifiers {
				let local = s.local.name().as_str();
				let origin = match import_names.get(local) {
					Some((spec, imported)) => imported_origin(*spec, imported, None),
					None => TypeOrigin::Local(local.to_owned()),
				};
				type_decls.push((s.exported.name().as_str().to_owned(), vec![origin]));
			}
		}
	}
	for (exported, spec, name) in re_exports {
		let origin = imported_origin(spec, &Imported::Named(name), None);
		type_decls.push((exported, vec![origin]));
	}
	let mut classes = Vec::new();
	let analyzed_class = |id: &IdentifierReference, member: Option<&str>| {
		Some((symbol_of(id)?.index(), member.map(str::to_owned)))
	};
	for (i, stmt) in body.iter().enumerate() {
		let class = match stmt {
			Statement::ExportDefaultDeclaration(d) => match &d.declaration {
				ExportDefaultDeclarationKind::ClassDeclaration(c) => c,
				_ => continue,
			},
			Statement::ExportDeclaration(d) => match &d.declaration {
				Declaration::ClassDeclaration(c) => c,
				_ => continue,
			},
			Statement::ClassDeclaration(c) => c,
			_ => continue,
		};
		let interfaces = class
			.implements
			.iter()
			.filter_map(|i| type_origin(&i.expression))
			.collect::<Vec<_>>();
		let parent = class
			.heritage
			.as_ref()
			.map(|h| match h.expression.get_inner_expression() {
				Expression::Identifier(id) => (origin_of(id, None), analyzed_class(id, None)),
				Expression::StaticMemberExpression(m) => match m.object.get_inner_expression() {
					Expression::Identifier(id) => {
						let member = Some(m.property.name.as_str());
						(origin_of(id, member), analyzed_class(id, member))
					}
					_ => (TypeOrigin::External, None),
				},
				_ => (TypeOrigin::External, None),
			});
		if !interfaces.is_empty() || parent.is_some() {
			classes.push((i as u32, interfaces, parent));
		}
	}

	// Keep the original UTF-8 offsets. Both streams encode signed start deltas,
	// since a parent and its children need not appear in byte order.
	let mut data = Vec::with_capacity(source.len() + ret.tokens.len() * 2 + nodes.len() * 2);
	data.extend_from_slice(source.as_bytes());
	let mut previous = 0;
	for t in &ret.tokens {
		write_start(&mut data, &mut previous, t.start());
		write_uint(&mut data, t.end() - t.start());
	}
	let node_offset = data.len();
	previous = 0;
	for node in nodes.iter() {
		let kind = node.kind();
		if matches!(
			kind,
			AstKind::Program(_)
				| AstKind::TSAsExpression(_)
				| AstKind::TSSatisfiesExpression(_)
				| AstKind::TSNonNullExpression(_)
				| AstKind::TSInstantiationExpression(_)
		) {
			continue;
		}
		write_start(&mut data, &mut previous, kind.span().start);
		data.push(kind.ty() as u8);
	}
	let syntax = Syntax {
		aliases: config
			.aliases()
			.iter()
			.map(|(name, _)| name.as_str())
			.collect(),
		types: type_decls,
		classes,
		segments,
		uses,
		pure: &config.settings.pure,
		scope,
		globals,
		paths: paths
			.iter()
			.map(|(pos, name, ..)| (*pos, name.as_str()))
			.collect(),
		specs: facts.specs.iter().map(|s| s.specifier.as_str()).collect(),
		bindings: &facts.bindings,
		pending_imports,
		stars: &facts.stars,
		contexts,
		variables,
		false_consts,
		operations,
		debug: std::env::var_os("RIPPLE_EFFECT_DEBUG").is_some(),
		source_size: source.len(),
		node_offset,
		excluded: merged.into_iter().map(|s| (s.start, s.end)).collect(),
	};
	let result: Extracted = extract(syntax, &data)?;
	finish(path, source, facts, paths, result)
}

#[derive(Deserialize)]
pub enum ParsedModule {
	Fatal(u64),
	Parsed(Box<ModuleFacts>),
}

#[derive(Deserialize)]
pub struct ModuleFacts {
	paths: Vec<PathUse>,
	tests: u32,
	specs: Vec<(String, bool)>,
	bindings: Vec<ImportBinding>,
	stars: Vec<u32>,
	loads: Vec<u32>,
	result: Extracted,
}

impl ParsedModule {
	pub fn facts(self, path: &str, source: &str) -> anyhow::Result<FileFacts> {
		match self {
			Self::Fatal(hash) => Ok(fatal_module(hash)),
			Self::Parsed(module) => module.facts(path, source),
		}
	}
}

impl ModuleFacts {
	fn facts(self, path: &str, source: &str) -> anyhow::Result<FileFacts> {
		let facts = FileFacts {
			tests: self.tests,
			specs: self
				.specs
				.into_iter()
				.map(|(specifier, type_only)| ImportSpec {
					specifier,
					type_only,
					root: false,
					data: None,
				})
				.collect(),
			bindings: self.bindings,
			stars: self.stars,
			loads: self.loads,
			..FileFacts::default()
		};
		finish(path, source, facts, self.paths, self.result)
	}
}

type PathUse = (u32, String, bool, Option<(String, String)>);

fn finish(
	path: &str,
	source: &str,
	mut facts: FileFacts,
	paths: Vec<PathUse>,
	result: Extracted,
) -> anyhow::Result<FileFacts> {
	for (start, end) in result.trace {
		let line = source[..start as usize].matches('\n').count() + 1;
		let text = &source
			[start as usize..source.floor_char_boundary((end as usize).min(start as usize + 100))];
		eprintln!("{path}:{line}: {}", text.replace('\n', " "));
	}
	facts.exports = result.targets;
	facts.path_segments = result.segments;
	facts.type_decls = result.types;
	anyhow::ensure!(
		!result.decls.is_empty() && result.included.len() == paths.len(),
		"incomplete declaration analysis for {path}"
	);
	facts.decls = result
		.decls
		.into_iter()
		.map(
			|((key, members, children), hash, refs, gate, uses, pinned)| Decl {
				key,
				members,
				children,
				hash,
				refs,
				gate,
				uses,
				pinned,
				..Decl::default()
			},
		)
		.collect();
	for (d, heritage) in result.classes {
		facts.decls[d as usize].heritage = heritage;
	}
	for (i, (_, specifier, root, data)) in paths.into_iter().enumerate() {
		if result.included[i] {
			facts.specs.push(ImportSpec {
				specifier,
				root,
				data,
				type_only: false,
			});
		}
	}
	for (spec, loaded) in result.imports {
		if loaded {
			facts.loads.push(spec);
		} else {
			facts.specs[spec as usize].type_only = true;
		}
	}
	facts.loads.sort_unstable();
	facts.global_effects = result.global;
	facts.order = result.order;
	for (name, hash) in result.exports {
		facts
			.export_decls
			.push((name.clone(), facts.decls.len() as u32));
		facts.decls.push(Decl {
			key: format!("<export>{name}"),
			hash,
			..Decl::default()
		});
	}
	if let Some(hash) = result.star {
		facts.star_decl = Some(facts.decls.len() as u32);
		facts.decls.push(Decl {
			key: "<export*>".to_owned(),
			hash,
			..Decl::default()
		});
	}
	Ok(facts)
}

type ClassSymbol = (usize, Option<String>);
type ClassHeritage = (
	u32,
	Vec<TypeOrigin>,
	Option<(TypeOrigin, Option<ClassSymbol>)>,
);

#[derive(Serialize)]
struct Syntax<'a> {
	aliases: Vec<&'a str>,
	types: Vec<(String, Vec<TypeOrigin>)>,
	classes: Vec<ClassHeritage>,
	segments: Vec<String>,
	uses: Vec<(u32, String)>,
	pure: &'a crate::config::CallPolicy,
	scope: ScopeInput<'a>,
	globals: Vec<(u32, String)>,
	paths: Vec<(u32, &'a str)>,
	specs: Vec<&'a str>,
	bindings: &'a [ImportBinding],
	pending_imports: Vec<(u32, Vec<u32>)>,
	stars: &'a [u32],
	contexts: Vec<(usize, Context)>,
	variables: Vec<(usize, bool, bool, bool)>,
	false_consts: Vec<&'a str>,
	operations: Vec<(u32, u32, usize, Operation)>,
	debug: bool,
	source_size: usize,
	node_offset: usize,
	excluded: Vec<(u32, u32)>,
}

type DeclarationFacts = (DeclarationLayout, u64, Vec<Ref>, u64, Vec<u64>, bool);
#[derive(Deserialize)]
struct Extracted {
	included: Vec<bool>,
	trace: Vec<(u32, u32)>,
	targets: Vec<(String, ExportTarget)>,
	types: Vec<(String, Vec<TypeOrigin>)>,
	classes: Vec<(u32, Vec<Heritage>)>,
	segments: Vec<u64>,
	decls: Vec<DeclarationFacts>,
	order: Vec<(u64, u32)>,
	imports: Vec<(u32, bool)>,
	global: bool,
	exports: Vec<(String, u64)>,
	star: Option<u64>,
}

fn write_start(data: &mut Vec<u8>, previous: &mut u32, start: u32) {
	let delta = start.wrapping_sub(*previous) as i32;
	write_uint(data, ((delta << 1) ^ (delta >> 31)) as u32);
	*previous = start;
}

fn write_uint(data: &mut Vec<u8>, mut value: u32) {
	while value >= 128 {
		data.push(value as u8 | 128);
		value >>= 7;
	}
	data.push(value as u8);
}

pub fn parse_modules(
	config: &Config,
	modules: &[(&str, &str)],
) -> anyhow::Result<Vec<Option<ParsedModule>>> {
	let results: Vec<Option<ParsedModule>> = extract(
		serde_json::json!({ "modules": modules, "policy": config.settings.module_policy }),
		&[],
	)?;
	anyhow::ensure!(results.len() == modules.len(), "incomplete module analysis");
	Ok(results)
}

pub fn analyze_file(path: &str, source: &str, config: &Config) -> anyhow::Result<FileFacts> {
	match parse_modules(config, &[(source, path)])?.pop().flatten() {
		Some(module) => module.facts(path, source),
		None => analyze(path, source, config),
	}
}

fn extract<T: serde::de::DeserializeOwned>(
	syntax: impl Serialize,
	data: &[u8],
) -> anyhow::Result<T> {
	thread_local! {
		static WORKER: RefCell<Option<Worker>> = const { RefCell::new(None) };
	}
	WORKER.with_borrow_mut(|worker| {
		let worker = match worker {
			Some(w) => w,
			None => worker.insert(Worker::start(
				concat!(
					include_str!("../facts.ts"),
					"\n",
					include_str!("../runner.ts"),
					"\nawait serveFacts(scanModules);"
				),
				&[
					("RIPPLE_PARSER", include_str!("../runnerPlugin.ts")),
					("RIPPLE_MODULES", include_str!("../modulePlugin.ts")),
					("RIPPLE_FACTS", include_str!("../facts.ts")),
				],
			)?),
		};
		worker.frame(syntax, data)
	})
}

#[cfg(test)]
mod tests {
	use super::*;

	fn analyze(path: &str, source: &str) -> FileFacts {
		super::analyze(path, source, crate::config::for_tests()).unwrap()
	}

	#[test]
	fn bun_module_facts_preserve_hashes_bindings_and_recovery() {
		let sources = [
			"export { x as value }; import { x } from './lib';",
			"import * as lib from './lib'; export const caf\u{e9} = { label: '\u{1f352}', value: lib.x } as const; export const result = caf\u{e9}.value;",
			"export enum E { A, B, C = 3 } export type T = { name: 'one' | 'two' };",
			"export function twice(x: number): number { return x * 2; } export const result = twice(3);",
			"export class Service { value = 4; get count() { return this.value; } static make() { return new Service(); } } export const instance = Service.make();",
			"import { log } from './logger'; function run() { log(42); } run();",
			"export const value = Math.max(1, 2) + Number(false);",
			"export const categories = Object.freeze({ view: localize('view'), test: localize('test') });",
			"import { Base, type I } from './lib'; export class Child extends Base implements I { constructor(x: number) { super(); this.x = x; } } new Child(1);",
			"const state = { x: 0 }; function update() { state.x = 1; } update(); export const result = state.x;",
			"export const add = x => (y: number) => x + y; export const n = add(1)(2);",
			"const x = 42; export const values = [1, 2].map(x => ({ value: x * 2 }));",
			"const off = false; if (off) { report(); } else { Math.max(1, 2); }",
			"const state = { x: 0 }; export const run = () => { if (state.x) return 1; return state['x']; }; run();",
			"export const result = (() => { const x = load(); return x.items[0].value; })();",
			"export function testValue(x: number) { while (x) { if (x > 2) throw new Error(); return (x + 1) * 2; } }",
			"import { read } from './api'; suite('nested', () => { test('first', () => read().value); it('second', async () => await read()); });",
			"export const { a: [x,,...rest], b = 5, ...extra } = obj; export const joined = [x, ...rest];",
			"const a = 1, b = 2; export const opts = { a, ...defaults, b };",
			"export function f({x}: Config, y = read(), ...rest: string[]) { return run(x, y, ...rest); }",
			"export const f = ([a, b] = read()) => a + b;",
			"const { source } = api; export const data = transform(source); export const get = () => source.read();",
			"export let count = 0; count++; export function add(n: number) { count += n; return count; }",
			"var state; state = load(); export const read = () => state;",
			"export let { a, b } = options; export const swap = () => (a = b, b++);",
			"export function sum(xs: number[]) { let n = 0; for (let i = 0; i < xs.length; ++i) { if (!xs[i]) continue; n += xs[i]; if (n > 10) break; } return n; }",
			"let obj = { a: 1 }; obj.a++; export const get = () => obj.a;",
			"const x = 1; const x = 2; export { x };",
			"export const x;",
			"const \u{3c0} = 1; const \u{3c0} = 2; export const read = () => \u{3c0};",
			"export const x: string; export const y = x;",
			"var x = 1; var x = 2; export const read = () => x;",
			"let x = 1; let x = 2; export function increment() { return ++x; }",
			"export const\nmissing: string; export const read = () => missing;",
			"export const url = new URL('./file.json', import.meta.url); export const dep = require('./dep');",
			"const data = 'src/path/data.json'; export const load = () => import('./lib.js'); export const config = '../file.json';",
			"type Truthy<T> = T extends false ? never : T; type Truthy<T> = T extends false ? never : T; export const x = 1;",
			"function run(x: number): number; function run(x: string): string; function run(x: any) { return x; } export const value = run(1);",
			"interface Options { read(): string; } export const get = (opts: Options) => opts.read();",
			"export function stub<T extends (...args: never[]) => unknown>(method: T): T { return method; }",
			"const obj = {a: 1}; const obj = {b: 2}; window.addEventListener('load', () => obj.b);",
			"export const product = globalThis._PRODUCT; export const pkg = self._PACKAGE;",
			"export const label = `hello`; export const file = `./data/pre-${label}-${id}.json`;",
			"const name = 'file'; export const x = tag`src/test/${name}.txt`; export const y = `../config.json`;",
			"export const parse = function(name: string) { return name?.trim()?.toUpperCase(); }; parse('a');",
			"const obj = { key: 1 }; delete obj.key; export const value = obj!.key;",
			"export const pattern = /a+b/gi; export const mask = 0xffn; export const ok = pattern.test('aab');",
			"export const handlers = { run() { return 42; }, 'label': 'a', [key]: 1 };",
			"export class X { static count = 0; static { X.count++; } }",
			"export function* ids() { yield 1; yield* more(); }",
			"const x = new Map; export const y = new (class extends mock<Service>() { get() { return x; } })();",
			"export const make = () => { class Impl { field = use(); static { log(); } } return new Impl(); };",
			"export default class extends Base { [Symbol.iterator]() { return iter(); } static run() { return new Base(); } }",
			"export namespace Token { export const None = 1; export function is(x: unknown) { return x === None; } } export const ok = Token.is(2);",
			"const x = 1; namespace A { const x = 2; export function f() { return x; } } export const result = A.f() + x;",
			"function read(...args: string[]) { return args.length ? args[0]",
			"import * as lib from './lib'; export class Child extends lib.Base { run() { return super.run(); } }",
			"export class Derived extends mixin(Base) { static create() { return new Derived(); } }",
			"export abstract class Shape { abstract size: number; abstract draw(): void; constructor(x: string); constructor(x: unknown) {} }",
			"export const make = create<string>; export const value = (make() ?? fallback) as Item; export const other = <Item>(get() || value);",
			"export namespace Api { export interface Options { id: number; } export const create = (o: Options) => o.id; }",
			"export class Box { #x = 0; #read(){ return this.#x; } set(x: number){ this.#x = x; this.#x++; return this.#read(); } has(o: object){ return #x in o; } }",
			"const f = get(); export const x = f!(); export const y = (enabled ? f : fallback)(); (test)('x', f); require!('./lib');",
			"export class A { read(){ return 1; } run(){ return this.read!() + (this.read)(); } }",
			"import * as api from './api'; export interface Service<T> extends api.Base<T> {} export class Impl implements api.Base<string> {} export type Alias = api.Base<number>;",
			"export interface Service { name: string; } export const Service = create<Service>(); export function read() { return Service.name; }",
			"export class Token {} export namespace Token { export const missing = new Token(); } export const x = Token.missing;",
			"export namespace Token { export const x = 2; export namespace Format { export function read(){return x;} } } export const y = Token.Format.read();",
			"export type Tagged<T> = T & { tag: string }; export type Identity<T> = T;",
			"import type { T } from './types'; export type Override<T, S> = Omit<T, keyof S> & (T & S); export type Imported = T;",
			"import * as api from './api'; export interface Service<api> extends api.Base {} export class Impl<T> implements T {}",
			"export namespace Config { export type X = string[]; export namespace X { export function valid() { return true; } } export function check(){ return X.valid(); } }",
			"export namespace Config { export enum Kind { A, B } export function read() { return Kind.A; } }",
			"let a, b, rest; export function set(v: any) { [a, b = 1, ...rest] = v; ({ a = 2, key: b, ...rest } = v); }",
			"export function dispose(item: any) { (item.value as unknown) = null; (item.count)++; }",
			"declare namespace Lib { function read(): number; } export default function read(this: unknown) { return Lib.read(); }",
			"import lib = require('./lib'); export = lib;",
			"import * as lib from './lib'; export import run = lib.run;",
			"export const load = (path: string) => import(path); export const json = import('./data.json', { with: { type: 'json' } });",
			"export type Name = `key-${string}` | `fixed` | 'a\\nb'; export function first(...[a, b]: [number, number]) { return a; }",
			"declare const api: External; export const { [key]: name, 'file-name': file } = api.read();",
			"'use strict'; export const obj = { 1: 'a', 2: 'b' }; export function run() { 'use strict'; return obj; }",
			"import data from './data.json' with { type: 'json' }; export const first = data[0];",
			"export const bits = (((value << 2))) >>> 0; if (((bits))) run(((bits)));",
			"declare class Service { read(): number; } export const x = new Service().read();",
			"import type Reader = require('./reader'); module Format { export function read(r: Reader) { return r.value; } }",
			"export function run(xs: string[]) { outer: for (const x of xs) { switch (x) { case 'skip': continue; case 'end': break outer; default: log(x); } } }",
			"const error = 1; export function run() { try { work(); } catch (error: unknown) { log(error); } finally { cleanup(error); } }",
			"for (const key in values) { try { read(key); } catch { debugger; } }",
			"export function f(n: number) { function next() { return --n; } do { log(n); } while (next()); }",
			"export class A { constructor(private readonly service: S, public name = 'name') {} read() { return this.service; } }",
			"import { Service } from './api'; export class A { constructor(@Service private readonly service: S) {} }",
			"import { inject, service } from './api'; export class A { constructor(@inject(service.key) private service: S) {} }",
			"@register('x') export class A { @memo get value() { return 1; } @init field = read(); }",
			"export class B { declare readonly name: string; [key: string]: unknown; }",
			"export const x = new C(value as Thing); export const y = consume(<Thing>value);",
			"export const run = (function () { return init(); })();",
			"export function pick(x: unknown) { const uri = Array.isArray(x) ? x[0] as (Uri | undefined) : undefined; if (uri?.authority) return uri; }",
			"export const f = (uri: Uri) => { if (uri?.authority) return uri.authority; };",
			"export function broken() {",
			"export const pattern = /unfinished[abc",
			"export const label = `unfinished ${x} text",
			"export const value = 'unfinished",
			"export const { :, ...rest } = source;",
			"export const [first, ), ...rest] = source;",
			"export const options = { ...defaults, : };",
			"export const value = call(...args;",
			"const base = 4; export enum Mask { None = -1, First = 1 << 1, Second = First | base, 'Other' = get() }",
			"const x = 3 const y = 4;",
			"export const x = ();",
			"export const x = ;",
		];
		assert_bun_parity("test.ts", &sources);
		for path in ["test.js", "test.mjs", "test.cjs", "test.mts", "test.cts"] {
			assert_bun_parity(
				path,
				&["const lib = require('./lib'); module.exports = () => lib.run();"],
			);
		}
		assert_bun_parity("test.jsx", &["export const view = () => <Card />;"]);
		for path in ["test.js", "test.cjs", "test.mjs"] {
			assert!(bun_modules(path, &["const el = <div>{name}</div>;"])[0].is_none());
		}
	}

	fn bun_modules(path: &str, sources: &[&str]) -> Vec<Option<ParsedModule>> {
		let inputs: Vec<_> = sources.iter().map(|source| (*source, path)).collect();
		let parsed = parse_modules(crate::config::for_tests(), &inputs).unwrap();
		assert_eq!(parsed.len(), sources.len());
		parsed
	}

	fn assert_bun_parity(path: &str, sources: &[&str]) {
		for (source, module) in sources.iter().zip(bun_modules(path, sources)) {
			let expected = analyze(path, source);
			let actual = module
				.unwrap_or_else(|| panic!("Bun skipped: {source}"))
				.facts(path, source)
				.unwrap();
			assert_eq!(
				serde_json::to_value(actual).unwrap(),
				serde_json::to_value(expected).unwrap(),
				"{source}"
			);
		}
	}

	#[test]
	fn bun_keeps_recoverable_declarations_out_of_fatal_results() {
		let sources = [
			"const { ...x? } = source;",
			"const [...x:y] = source;",
			"const [...x=y] = source;",
			"const {...x:y} = source;",
			"const x = 1; 'unfinished",
		];
		for (source, module) in sources.iter().zip(bun_modules("test.ts", &sources)) {
			assert!(module.is_none());
			let facts = analyze("test.ts", source);
			assert!(!facts.error);
			assert!(facts.decls.iter().any(|decl| decl.key == "x"));
		}
	}

	#[test]
	fn bun_tsx_preserves_component_references_and_fatal_hashes() {
		let sources = [
			"import { Card } from './ui'; export const view = <><Card title=\"test\" {...opts}><span>Hello {name}</span></Card></>;",
			"export const view = <div>{value}</div>;",
			"export const view = <div>{x + }</div>;",
		];
		assert_bun_parity("test.tsx", &sources);
	}

	fn key_hashes(f: &FileFacts) -> Vec<(String, u64)> {
		f.decls.iter().map(|d| (d.key.clone(), d.hash)).collect()
	}

	fn find<'a>(f: &'a FileFacts, key: &str) -> (u32, &'a Decl) {
		let i = f
			.decls
			.iter()
			.position(|d| d.key == key)
			.unwrap_or_else(|| panic!("no declaration {key}"));
		(i as u32, &f.decls[i])
	}

	#[test]
	fn types_comments_and_formatting_do_not_change_hashes() {
		let a = analyze(
			"a.ts",
			"import { A } from './a.js';\nexport function f(x: number): string { return String(x) + g(x); }\nexport interface I { a: A }\nfunction g(x) { return x.y; }\n",
		);
		let b = analyze(
			"a.ts",
			"import { A } from './a.js';\n// comment\nexport function f(x: string | number):   string {\n\treturn String(x as any) + g<number>(x satisfies unknown);\n}\nexport interface I { a: A; b: number }\nfunction g<T>(x: T) { return x!.y; }\n",
		);
		assert_eq!(key_hashes(&a), key_hashes(&b));
	}

	#[test]
	fn long_utf8_tokens_and_comments_preserve_member_boundaries() {
		let module = |comment: &str, suffix: &str| {
			let text = "\u{1f680}".repeat(5000);
			analyze(
				"a.ts",
				&format!(
					"const caf\u{e9} = 1; /*{comment}*/ export const obj = {{ first: '{text}{suffix}', second: caf\u{e9} }};"
				),
			)
		};
		let a = module("", "a");
		let b = module(&"\u{754c}".repeat(6000), "a");
		let c = module("", "b");
		assert_eq!(key_hashes(&a), key_hashes(&b));
		assert_ne!(find(&a, "obj.first").1.hash, find(&c, "obj.first").1.hash);
		assert_eq!(find(&a, "obj").1.hash, find(&c, "obj").1.hash);
		assert_eq!(
			find(&b, "obj.second").1.refs,
			[Ref::Local(find(&b, "caf\u{e9}").0)]
		);
	}

	#[test]
	fn significant_line_breaks_change_hashes() {
		let hash = |src: &str| {
			analyze("a.ts", src)
				.decls
				.iter()
				.find(|d| d.key == "f")
				.unwrap()
				.hash
		};
		// Automatic semicolon insertion: `return` followed by a line break returns undefined.
		assert_ne!(
			hash("export function f() { return 1; }\n"),
			hash("export function f() { return\n1; }\n")
		);
		// `a\n++b` is `a; ++b`, while `a++\nb` is `a++; b`: the same tokens.
		assert_ne!(
			hash("export function f(a, b) { a\n++b }\n"),
			hash("export function f(a, b) { a++\nb }\n")
		);
	}

	#[test]
	fn body_changes_are_isolated_to_their_declaration() {
		let a = analyze(
			"a.ts",
			"export function f() { return 1; }\nexport function g() { return f(); }\n",
		);
		let b = analyze(
			"a.ts",
			"export function f() { return 2; }\nexport function g() { return f(); }\n",
		);
		let ka = key_hashes(&a);
		let kb = key_hashes(&b);
		assert_ne!(ka[1], kb[1]);
		assert_eq!(ka[2], kb[2]);
		assert_eq!(a.decls[2].refs, vec![Ref::Local(1)]);
	}

	#[test]
	fn type_only_imports_do_not_load() {
		let f = analyze(
			"a.ts",
			"import { IFoo } from './foo.js';\nimport { Bar } from './bar.js';\nimport './side.js';\nexport class C implements IFoo { b = new Bar(); }\n",
		);
		let loaded: Vec<&str> = f
			.loads
			.iter()
			.map(|&s| f.specs[s as usize].specifier.as_str())
			.collect();
		assert_eq!(loaded, vec!["./bar.js", "./side.js"]);
		assert_eq!(
			f.decls[1].refs,
			vec![Ref::Import {
				binding: 1,
				member: None
			}]
		);
		assert!(!f.decls[1].pinned);
	}

	#[test]
	fn load_time_effects_pin_declarations() {
		let f = analyze(
			"a.ts",
			"export const color = registerColor('x');\nexport const label = localize('a', 'b');\nexport const fn = () => register();\nclass S { constructor(@IFoo foo: IFoo) {} @memoize() get x() { return 1; } }\n",
		);
		let pinned: Vec<(&str, bool)> = ["color", "label", "fn", "S"]
			.iter()
			.map(|k| (*k, find(&f, k).1.pinned))
			.collect();
		assert_eq!(
			pinned,
			vec![
				("color", true),
				("label", false),
				("fn", false),
				("S", false)
			]
		);
	}

	#[test]
	fn enum_and_object_members_are_separate_declarations() {
		let a = analyze(
			"a.ts",
			"export enum Config { A = 'a', B = 'b' }\nexport const Keys = { x: 1, y: 2 } as const;\nexport function f() { return Config.A + Keys.y; }\nexport function g() { return Object.keys(Keys); }\n",
		);
		let b = analyze(
			"a.ts",
			"export enum Config { A = 'a', B = 'b', C = 'c' }\nexport const Keys = { x: 1, y: 2, z: 3 } as const;\nexport function f() { return Config.A + Keys.y; }\nexport function g() { return Object.keys(Keys); }\n",
		);
		let keys = |f: &FileFacts| {
			f.decls
				.iter()
				.map(|d| d.key.clone())
				.filter(|k| !k.starts_with("<export>"))
				.collect::<Vec<_>>()
		};
		assert_eq!(
			keys(&a),
			vec![
				"<init>", "Config", "Config.A", "Config.B", "Keys", "Keys.x", "Keys.y", "f", "g"
			]
		);
		assert_eq!(
			find(&a, "f").1.refs,
			vec![
				Ref::Local(find(&a, "Config.A").0),
				Ref::Local(find(&a, "Keys.y").0)
			]
		);
		// Adding members changes the parents (for opaque users like `g`), not the existing members.
		assert_eq!(find(&a, "Config.A").1.hash, find(&b, "Config.A").1.hash);
		assert_eq!(find(&a, "Keys.y").1.hash, find(&b, "Keys.y").1.hash);
		assert_ne!(find(&a, "Keys").1.hash, find(&b, "Keys").1.hash);
	}

	#[test]
	fn only_stable_members_of_wrapped_objects_are_isolated() {
		let source = |wrapper: &str, value: u32| {
			analyze(
				"a.ts",
				&format!(
					"export const config = {wrapper}({{ before: 0, ...defaults, after: {value} }});\nexport const get = () => config.after;"
				),
			)
		};
		let a = source("Object.freeze", 1);
		let b = source("Object.freeze", 2);
		assert_eq!(find(&a, "config").1.hash, find(&b, "config").1.hash);
		assert_ne!(
			find(&a, "config.after").1.hash,
			find(&b, "config.after").1.hash
		);
		assert_eq!(
			find(&a, "get").1.refs,
			vec![Ref::Local(find(&a, "config.after").0)]
		);
		assert!(!a.decls.iter().any(|d| d.key == "config.before"));
		let opaque = source("transform", 1);
		assert_eq!(
			find(&opaque, "get").1.refs,
			vec![Ref::Local(find(&opaque, "config").0)]
		);
		assert_ne!(
			find(&opaque, "config").1.hash,
			find(&source("transform", 2), "config").1.hash
		);
	}

	#[test]
	fn implicit_enum_values_depend_on_previous_members() {
		let a = analyze("a.ts", "export enum E { A, B, C }\n");
		let b = analyze("a.ts", "export enum E { X, A, B, C }\n");
		assert_ne!(find(&a, "E.B").1.hash, find(&b, "E.B").1.hash);
	}

	#[test]
	fn namespace_members_are_separate_declarations() {
		let a = analyze(
			"a.ts",
			"export namespace Token { export const None = 1; export function is(x: unknown) { return x === None; } }\nexport function f() { return Token.is(2); }\n",
		);
		let b = analyze(
			"a.ts",
			"export namespace Token { export const None = 1; export function is(x: unknown) { return x === None; } export function from() { return 3; } }\nexport function f() { return Token.is(2); }\n",
		);
		assert_eq!(
			find(&a, "f").1.refs,
			vec![Ref::Local(find(&a, "Token.is").0)]
		);
		assert_eq!(
			find(&a, "Token.is").1.refs,
			vec![Ref::Local(find(&a, "Token.None").0)]
		);
		assert_eq!(find(&a, "Token.is").1.hash, find(&b, "Token.is").1.hash);
	}

	#[test]
	fn merged_exports_keep_each_declaration_but_ignore_shadowed_uses() {
		let facts = analyze(
			"a.ts",
			"function Token() {} namespace Token { export const kind = 1; }
			export { Token as Alias };
			export function local(Token: number) { return Token; }
			export function outer() { return Token; }",
		);
		let targets: Vec<_> = facts
			.exports
			.iter()
			.filter_map(|(name, target)| match target {
				ExportTarget::Local(d) if name == "Alias" => Some(*d),
				_ => None,
			})
			.collect();
		assert_eq!(
			targets,
			[find(&facts, "Token").0, find(&facts, "Token#1").0]
		);
		assert_eq!(
			find(&facts, "outer").1.refs,
			targets.into_iter().map(Ref::Local).collect::<Vec<_>>()
		);
		assert!(find(&facts, "local").1.refs.is_empty());
	}

	#[test]
	fn class_methods_are_gated_by_name() {
		let a = analyze(
			"a.ts",
			"export class Service { constructor() { this.x = 1; } send() { return helper(); } static create() { return new Service(); } }\nfunction helper() { return 1; }\nexport function use(s: Service) { return s.send(); }\n",
		);
		let send = find(&a, "Service.prototype.send").1;
		assert_eq!(send.gate, name_id("send"));
		assert_eq!(send.refs, vec![Ref::Local(find(&a, "helper").0)]);
		assert_eq!(find(&a, "Service.create").1.gate, 0);
		assert!(find(&a, "use").1.uses.contains(&name_id("send")));
		assert_eq!(
			find(&a, "Service")
				.1
				.members
				.iter()
				.map(|(n, _)| n.to_string())
				.collect::<Vec<_>>(),
			vec!["create"]
		);
	}

	#[test]
	fn global_effects_and_injected_globals() {
		let pure = analyze(
			"a.ts",
			"let isWindows = false;\nif (typeof process === 'object') { isWindows = process.platform === 'win32'; }\nexport { isWindows };\n",
		);
		assert!(!pure.global_effects);
		let registers = analyze(
			"a.ts",
			"import { register } from './r.js';\nregister('x');\n",
		);
		assert!(registers.global_effects);
		let product = analyze(
			"a.ts",
			"export const product = globalThis._PRODUCT;\nexport const other = globalThis._OTHER;\n",
		);
		assert_eq!(
			(&product.decls[1].refs, &product.decls[2].refs),
			(&vec![Ref::Global("_PRODUCT".into())], &vec![])
		);
	}

	#[test]
	fn writes_to_built_in_globals_are_global_effects() {
		let effects = |source: &str| analyze("a.ts", source).global_effects;
		assert_eq!(
			[
				"Error.stackTraceLimit = 0;\n",
				"(Error as any).prepareStackTrace ??= undefined;\n",
				"(Object.prototype as any)['last'] = undefined;\n",
				"Error.stackTraceLimit--;\n",
				"Object.freeze(Array.prototype);\n",
				"delete (console as any).log;\n",
				"Promise = class { } as any;\n",
				"class Quiet { constructor() { console.warn = () => { }; } }\nnew Quiet();\n",
				// Calling their methods, or changing what calls return or local values, is not.
				"console.log(Error.stackTraceLimit);\n",
				"Object.assign(Object.create(null), { a: 1 });\n",
				"const o: any = {};\no.max = Math.max(1, 2);\n",
				"export function quiet() { console.warn = () => { }; }\n",
			]
			.map(effects),
			[
				true, true, true, true, true, true, true, true, false, false, false, false
			]
		);
	}

	#[test]
	fn load_time_calls_of_local_functions_depend_on_their_effects() {
		let pure = analyze(
			"a.ts",
			"function lang() { return globalThis._LANGUAGE; }\nconst isPseudo = lang() === 'pseudo';\nexport function f() { return isPseudo; }\n",
		);
		assert!(!pure.global_effects);
		let registers = analyze(
			"a.ts",
			"import { registry } from './r.js';\nfunction setup() { registry.add(1); }\nfunction init() { setup(); }\ninit();\n",
		);
		assert!(registers.global_effects);
	}

	#[test]
	fn callbacks_of_load_time_calls_run_at_load() {
		let f = analyze(
			"a.ts",
			"import { registry } from './r.js';\nexport const ids = ['a', 'b'].map(id => registry.add(id));\n",
		);
		assert!(f.global_effects);
		assert!(find(&f, "ids").1.pinned);
		let pure = analyze(
			"a.ts",
			"export const generateUuid = (function () { return crypto.randomUUID.bind(crypto); })();\n",
		);
		assert!(!pure.global_effects);
	}

	#[test]
	fn only_executed_callbacks_pin_writes_to_module_state() {
		let source = |flag: &str| {
			format!(
				"const disabled = false;
			export const state = {{ count: 0, other: 0 }};
			const writer = {{ run() {{ this.update(); }}, update() {{ state['count']++; }} }};
			const init = (() => {{ if ({flag}) [1].forEach(() => writer.run()); }})();"
			)
		};
		let skipped = analyze("a.ts", &source("disabled"));
		let active = analyze("a.ts", &source("true"));
		let writer = Ref::Local(find(&active, "init").0);
		assert!(find(&active, "state.count").1.refs.contains(&writer));
		assert!(!find(&active, "state.other").1.refs.contains(&writer));
		assert!(!find(&skipped, "state.count").1.refs.contains(&writer));
		assert!(!active.global_effects);
	}

	#[test]
	fn configured_pure_calls_do_not_pin_declarations() {
		let f = analyze(
			"a.ts",
			"export const a = localize('a', 'b');\nexport const b = URI.parse('x');\nexport const c = translate('a', 'b');\nexport const D = URI.from({ x: 1, y: 2 });\n",
		);
		let pinned: Vec<(&str, bool)> = ["a", "b", "c"]
			.iter()
			.map(|k| (*k, find(&f, k).1.pinned))
			.collect();
		assert_eq!(pinned, vec![("a", false), ("b", false), ("c", true)]);
		assert_eq!(find(&f, "D").1.members.len(), 2);
	}

	#[test]
	fn import_list_changes_do_not_change_the_initializer() {
		let a = analyze(
			"a.ts",
			"import { x } from './x.js';\nexport function f() { return x; }\n",
		);
		let b = analyze(
			"a.ts",
			"import { x } from './x.js';\nimport { y } from './y.js';\nexport function f() { return x; }\nexport function g() { return y; }\n",
		);
		assert_eq!(a.decls[0].hash, b.decls[0].hash);
	}

	#[test]
	fn namespace_member_access_is_tracked() {
		let f = analyze(
			"a.ts",
			"import * as strings from './strings.js';\nexport function f(s: string) { return strings.trim(s); }\n",
		);
		assert_eq!(
			f.decls[1].refs,
			vec![Ref::Import {
				binding: 0,
				member: Some("trim".into())
			}]
		);
	}

	#[test]
	fn members_with_the_same_name_have_distinct_keys() {
		let f = analyze(
			"a.ts",
			"export class P {\n\tequals(o) { return P.equals(this, o); }\n\tstatic equals(a, b) { return a === b; }\n\tget x() { return 1; }\n\tset x(v) { }\n}\n",
		);
		let keys: Vec<&str> = f
			.decls
			.iter()
			.map(|d| d.key.as_str())
			.filter(|k| k.starts_with("P."))
			.collect();
		assert_eq!(
			keys,
			vec![
				"P.prototype.equals",
				"P.equals",
				"P.prototype.x",
				"P.prototype.x#1"
			]
		);
	}

	#[test]
	fn this_in_static_and_object_members_depends_on_the_sibling_or_the_parent() {
		let f = analyze(
			"a.ts",
			"import { A } from './a.js';\nexport class E extends A {\n\tstatic run(c) { return this._inner(c); }\n\tstatic _inner(c) { return c.apply(); }\n\tstatic make() { return new this(); }\n\tstatic base() { return super.base(); }\n\tsend() { return this._inner(); }\n}\nexport const K = { a: 1, b() { return this.a; } };\n",
		);
		let refs = |key: &str| find(&f, key).1.refs.clone();
		let local = |key: &str| Ref::Local(find(&f, key).0);
		assert_eq!(
			(
				refs("E.run"),
				refs("E.make"),
				refs("E.base"),
				refs("E.prototype.send"),
				refs("K.b")
			),
			(
				vec![local("E._inner")],
				vec![local("E")],
				vec![local("E")],
				vec![],
				vec![local("K.a")]
			)
		);
	}
}
