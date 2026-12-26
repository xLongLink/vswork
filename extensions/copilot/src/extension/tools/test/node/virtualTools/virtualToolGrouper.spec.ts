/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LanguageModelToolInformation } from 'vscode';
import { EmbeddingType, IEmbeddingsComputer } from '../../../../../platform/embeddings/common/embeddingsComputer';
import { IEndpointProvider } from '../../../../../platform/endpoint/common/endpointProvider';
import { IChatEndpoint } from '../../../../../platform/networking/common/networking';
import { ITestingServicesAccessor } from '../../../../../platform/test/node/services';
import { LanguageModelToolExtensionSource, LanguageModelToolMCPSource } from '../../../../../util/common/test/shims/chatTypes';
import { mock } from '../../../../../util/common/test/simpleMock';
import { CancellationToken } from '../../../../../util/vs/base/common/cancellation';
import { IInstantiationService } from '../../../../../util/vs/platform/instantiation/common/instantiation';
import { createExtensionUnitTestingServices } from '../../../../test/node/services';
import { IToolEmbeddingsComputer } from '../../../common/virtualTools/toolEmbeddingsComputer';
import { EMBEDDINGS_GROUP_NAME, VIRTUAL_TOOL_NAME_PREFIX, VirtualTool } from '../../../common/virtualTools/virtualTool';
import { VirtualToolGrouper } from '../../../common/virtualTools/virtualToolGrouper';
import { describeBulkToolGroups } from '../../../common/virtualTools/virtualToolSummarizer';
import { START_GROUPING_AFTER_TOOL_COUNT, TOOLS_AND_GROUPS_LIMIT } from '../../../common/virtualTools/virtualToolsConstants';

vi.mock('../../../common/virtualTools/virtualToolSummarizer', () => ({ describeBulkToolGroups: vi.fn() }));

function tool(name: string, source?: LanguageModelToolInformation['source']): LanguageModelToolInformation {
	return { name, description: `Tool for ${name}`, inputSchema: undefined, source, tags: [] };
}

function group(name: string, contents: LanguageModelToolInformation[] = []) {
	return new VirtualTool(VIRTUAL_TOOL_NAME_PREFIX + name, name, 0, {}, contents);
}

describe('Virtual tool name collisions', () => {
	it.each([true, false])('keeps the registered name when the group comes first: %s', groupFirst => {
		const virtual = group('foo', [tool('child')]);
		virtual.isExpanded = true;
		const real = tool(virtual.name);
		const result = VirtualToolGrouper.deduplicateGroups(groupFirst ? [virtual, real] : [real, virtual]);
		expect(result).toContain(real);
		expect(result.find(item => item instanceof VirtualTool)).toMatchObject({ name: 'activate_foo_2', contents: virtual.contents, isExpanded: true });
	});

	it('keeps both groups when summaries produce the same name', () => {
		const groups = [group('foo'), group('foo')];
		expect(VirtualToolGrouper.deduplicateGroups(groups).map(t => t.name)).toEqual(['activate_foo', 'activate_foo_2']);
	});

	it('skips suffixes already registered by tools', () => {
		const result = VirtualToolGrouper.deduplicateGroups([group('foo'), tool('activate_foo'), tool('activate_foo_2')]);
		expect(result.map(t => t.name)).toEqual(['activate_foo_3', 'activate_foo', 'activate_foo_2']);
	});

	it('keeps only the first registration of a duplicate tool', () => {
		const first = tool('foo');
		expect(VirtualToolGrouper.deduplicateGroups([first, { ...first, description: 'duplicate' }])).toEqual([first]);
	});
});

describe('Virtual Tools - Grouper', () => {
	let accessor: ITestingServicesAccessor;
	let grouper: VirtualToolGrouper;
	let root: VirtualTool;
	const extension = new LanguageModelToolExtensionSource('test.extension', 'Test');
	const mcp = new LanguageModelToolMCPSource('Test server', 'server', undefined);
	const token = CancellationToken.None;
	const builtins = (count: number) => Array.from({ length: count }, (_, i) => tool(`builtin_${i}`));
	const tools = (source: LanguageModelToolInformation['source'], prefix = 'ext') => Array.from({ length: 6 }, (_, i) => tool(`${prefix}_${i}`, source));
	const groups = () => root.contents.filter((t): t is VirtualTool => t instanceof VirtualTool && !t.metadata.wasEmbeddingsMatched);
	function predictions() {
		const matches = root.contents.filter((t): t is VirtualTool => t instanceof VirtualTool && !!t.metadata.wasEmbeddingsMatched);
		expect(matches).toHaveLength(1);
		return matches[0];
	}

	beforeEach(() => {
		const services = createExtensionUnitTestingServices();
		services.define(IEndpointProvider, new class extends mock<IEndpointProvider>() {
			override async getChatEndpoint() { return new class extends mock<IChatEndpoint>() { }(); }
		}());
		accessor = services.createTestingAccessor();
		grouper = accessor.get(IInstantiationService).createInstance(VirtualToolGrouper);
		root = group('');
		root.isExpanded = true;
		vi.mocked(describeBulkToolGroups).mockImplementation(async (_, clusters) => clusters.map(items => ({
			name: items[0].name, summary: 'Test summary', tools: items
		})));
	});

	afterEach(() => {
		accessor.dispose();
		vi.restoreAllMocks();
		vi.clearAllMocks();
	});

	it.each([0, 1, 3, START_GROUPING_AFTER_TOOL_COUNT - 1])('keeps %i built-in tools directly accessible', async count => {
		const items = builtins(count);
		await grouper.addGroups('', root, items, token);
		expect(root.contents).toEqual(items);
	});

	it('retains every built-in above the grouping threshold', async () => {
		const items = builtins(START_GROUPING_AFTER_TOOL_COUNT + 1);
		await grouper.addGroups('', root, items, token);
		expect(root.contents.filter(t => !(t instanceof VirtualTool))).toEqual(items);
		expect(predictions().contents).toEqual([]);
	});

	it.each([extension, mcp])('groups tools from $label into the last available slot', async source => {
		const items = tools(source);
		await grouper.addGroups('', root, [...builtins(TOOLS_AND_GROUPS_LIMIT - 1), ...items], token);
		expect(groups().map(g => g.contents)).toEqual([items]);
	});

	it('separates extension and MCP tools while preserving built-ins', async () => {
		const direct = builtins(TOOLS_AND_GROUPS_LIMIT - 2);
		const extTools = tools(extension);
		const mcpTools = tools(mcp, 'mcp');
		await grouper.addGroups('', root, [...direct, ...extTools, ...mcpTools], token);
		expect(root.contents.filter(t => !(t instanceof VirtualTool))).toEqual(direct);
		expect(groups().map(g => g.contents)).toEqual([extTools, mcpTools]);
	});

	it('leaves a single extension tool ungrouped', async () => {
		const single = tool('single', extension);
		await grouper.addGroups('', root, [...builtins(START_GROUPING_AFTER_TOOL_COUNT), single], token);
		expect(root.contents).toContain(single);
	});

	it('divides a large toolset into embedding clusters within its slot budget', async () => {
		const items = tools(extension);
		await grouper.addGroups('', root, [...builtins(TOOLS_AND_GROUPS_LIMIT - 3), ...items], token);
		expect(groups()).toHaveLength(3);
		expect(groups().flatMap(g => g.contents)).toEqual(items);
	});

	it('preserves expansion and last use across regrouping', async () => {
		const items = [...builtins(TOOLS_AND_GROUPS_LIMIT - 1), ...tools(extension)];
		await grouper.addGroups('', root, items, token);
		const [original] = groups();
		original.isExpanded = true;
		original.lastUsedOnTurn = 5;
		await grouper.addGroups('', root, items, token);
		expect(groups()[0]).toMatchObject({ name: original.name, isExpanded: true, lastUsedOnTurn: 5 });
	});

	it('reuses cached descriptions and refreshes them when tool descriptions change', async () => {
		const items = [...builtins(TOOLS_AND_GROUPS_LIMIT - 1), ...tools(extension)];
		await grouper.addGroups('', root, items, token);
		await grouper.addGroups('', root, items, token);
		expect(describeBulkToolGroups).toHaveBeenCalledOnce();
		expect(groups()[0].description).toContain('Test summary');
		items[items.length - 1] = { ...items[items.length - 1], description: 'updated' };
		await grouper.addGroups('', root, items, token);
		expect(describeBulkToolGroups).toHaveBeenCalledTimes(2);
	});

	describe('embedding ranking', () => {
		const items = tools(extension);
		beforeEach(() => {
			root.contents = [...items];
			vi.spyOn(accessor.get(IEmbeddingsComputer), 'computeEmbeddings').mockResolvedValue({
				type: EmbeddingType.text3small_512, values: [{ type: EmbeddingType.text3small_512, value: [1] }]
			});
		});

		function rank(...names: string[]) {
			vi.spyOn(accessor.get(IToolEmbeddingsComputer), 'retrieveSimilarEmbeddingsForAvailableTools').mockResolvedValueOnce(names);
		}

		it('exposes matched tools in an expanded group and excludes built-ins', async () => {
			await grouper.addGroups('query', root, [...builtins(START_GROUPING_AFTER_TOOL_COUNT), ...items], token);
			expect(predictions()).toMatchObject({ isExpanded: true, metadata: { wasExpandedByDefault: true, canBeCollapsed: false }, contents: items });
		});

		it('skips embedding computation for an empty query', async () => {
			await grouper.recomputeEmbeddingRankings('', root, token);
			expect(accessor.get(IEmbeddingsComputer).computeEmbeddings).not.toHaveBeenCalled();
			expect(predictions().contents).toEqual([]);
		});

		it('keeps predictions in relevance order without removing tools', async () => {
			rank('ext_3', 'ext_0');
			await grouper.recomputeEmbeddingRankings('query', root, token);
			expect(predictions().contents).toEqual([items[3], items[0]]);
			expect(root.contents.filter(t => !(t instanceof VirtualTool))).toEqual(items);
		});

		it('replaces previous matches on a new query', async () => {
			rank('ext_1');
			await grouper.recomputeEmbeddingRankings('first', root, token);
			expect(predictions().contents).toEqual([items[1]]);
			rank('ext_2');
			await grouper.recomputeEmbeddingRankings('second', root, token);
			expect(predictions().contents).toEqual([items[2]]);
		});

		it.each([{ names: [] }, { names: ['unknown'] }])('ignores missing predictions: $names', async ({ names }) => {
			rank(...names);
			await grouper.recomputeEmbeddingRankings('query', root, token);
			expect(predictions().contents).toEqual([]);
			expect(root.contents.filter(t => !(t instanceof VirtualTool))).toEqual(items);
		});

		it('keeps a real tool named like the predictions group', async () => {
			const real = tool(EMBEDDINGS_GROUP_NAME, extension);
			root.contents.push(real);
			await grouper.recomputeEmbeddingRankings('query', root, token);
			expect(root.contents).toContain(real);
			expect(predictions().name).not.toBe(real.name);
		});

		it('retains all tools if embedding computation fails', async () => {
			vi.mocked(accessor.get(IEmbeddingsComputer).computeEmbeddings).mockRejectedValue(new Error('unavailable'));
			await grouper.recomputeEmbeddingRankings('query', root, token);
			expect(root.contents).toEqual(items);
		});
	});
});
