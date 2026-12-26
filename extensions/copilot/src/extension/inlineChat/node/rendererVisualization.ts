/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HTMLTracer, ITraceData, Raw } from '@vscode/prompt-tsx';
import { IDebugValueEditorGlobals } from '../../../util/common/debugValueEditorGlobals';

type PromptTree = ITraceData['renderedTree']['container'];
interface RenderedNode {
	label: string;
	codicon: string;
	range: [number, number] | undefined;
	children: RenderedNode[];
}

export class VisualizationTracer extends HTMLTracer {
	constructor(private readonly run: VisualizationTestRun, private readonly label: string) {
		super();
	}

	override didMaterializeTree(data: ITraceData): void {
		super.didMaterializeTree(data);
		const { container } = data.renderedTree;
		this.run.addData('Prompt ' + this.label, () => visualize(container));
		this.run.reload();
	}
}

function visualize(tree: PromptTree) {
	let source = '';
	let offset = 0;
	function walk(item: PromptTree | PromptTree['children'][number]): RenderedNode {
		if ('children' in item) {
			const label = 'role' in item ? Raw.ChatRole[item.role] + 'Message' : item.name ?? 'Prompt';
			if ('role' in item) {
				source += '\n======== ' + label + ' ========\n';
				offset = source.length;
				source += item.text.filter(chunk => typeof chunk === 'string').join('');
			}
			const children = item.children.map(walk).filter(child => child.label !== 'LineBreak');
			const ranges = children.map(child => child.range).filter(range => !!range);
			return { label, codicon: 'symbol-class', children, range: ranges.length ? [ranges[0][0], ranges[ranges.length - 1][1]] : undefined };
		}
		if ('text' in item) {
			const start = source.indexOf(item.text, offset);
			if (start >= 0) {
				offset = start + item.text.length;
				return { label: item.text === '\n' ? 'LineBreak' : 'Text', codicon: 'text-size', range: [start, offset], children: [] };
			}
		}
		return { label: item.constructor.name, codicon: 'symbol-class', range: undefined, children: [] };
	}

	const root = walk(tree);
	return { root, source, $fileExtension: 'ast.w' };
}

export class VisualizationTestRun {
	private static _instance: VisualizationTestRun | undefined = undefined;
	public static get instance() { return this._instance; }

	public static startRun() {
		this._instance = new VisualizationTestRun();
	}

	private readonly g = globalThis as any as IDebugValueEditorGlobals;

	private _data: readonly any[] = [];
	private _knownLabels: Set<string> = new Set();

	constructor() {
		this.g.$$debugValueEditor_properties = [];
	}

	public addData(label: string, getData: () => unknown, suffix?: string, property?: string): void {
		const propertyName = 'debugValueProperty###' + label;
		(globalThis as any)[propertyName] = () => {
			const data = getData();
			if (suffix) {
				return { [suffix]: data };
			}
			return data;
		};

		if (!this._knownLabels.has(propertyName)) {
			this._knownLabels.add(propertyName);
			const suffixStr = suffix ? `.${suffix}` : '';
			this._data = [...this._data, { label, expression: `globalThis[${JSON.stringify(propertyName)}]()${suffixStr}${property ?? ''}` }];
			this.g.$$debugValueEditor_properties = this._data;
		} else {
			this.g.$$debugValueEditor_refresh?.('{}');
		}
	}

	public reload(): void {
		this.g.$$debugValueEditor_refresh?.('{}');
	}
}
