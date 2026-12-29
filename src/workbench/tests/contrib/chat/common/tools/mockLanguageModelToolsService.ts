/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Emitter, Event } from '@vswork/core/common/event.js';
import { Disposable, IDisposable } from '@vswork/core/common/lifecycle.js';
import { constObservable, IObservable, IReader } from '@vswork/core/common/observable.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import { URI } from '@vswork/core/common/uri.js';
import { IProgressStep } from '@vswork/platform/progress/common/progress.js';
import { MockContextKeyService } from '@vswork/platform/tests/keybinding/common/mockKeybindingService.js';

import { ChatRequestToolReferenceEntry } from '../../../../../src/contrib/chat/common/attachments/chatVariableEntries.js';
import { IVariableReference } from '../../../../../src/contrib/chat/common/chatModes.js';
import { IChatToolInvocation } from '../../../../../src/contrib/chat/common/chatService/chatService.js';
import { ILanguageModelChatMetadata } from '../../../../../src/contrib/chat/common/languageModels.js';
import {
    CountTokensCallback,
    IBeginToolCallOptions,
    ILanguageModelToolsService,
    IToolData,
    IToolImpl,
    IToolInvocation,
    IToolInvokedEvent,
    IToolResult,
    IToolSet,
    ToolAndToolSetEnablementMap,
    ToolDataSource,
    ToolSet
} from '../../../../../src/contrib/chat/common/tools/languageModelToolsService.js';

export class MockLanguageModelToolsService extends Disposable implements ILanguageModelToolsService {
    _serviceBrand: undefined;
    vscodeToolSet: ToolSet = new ToolSet(
        'vscode',
        'vscode',
        ThemeIcon.fromId(Codicon.code.id),
        ToolDataSource.Internal,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new MockContextKeyService()
    );
    executeToolSet: ToolSet = new ToolSet(
        'execute',
        'execute',
        ThemeIcon.fromId(Codicon.terminal.id),
        ToolDataSource.Internal,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new MockContextKeyService()
    );
    readToolSet: ToolSet = new ToolSet(
        'read',
        'read',
        ThemeIcon.fromId(Codicon.book.id),
        ToolDataSource.Internal,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new MockContextKeyService()
    );
    agentToolSet: ToolSet = new ToolSet(
        'agent',
        'agent',
        ThemeIcon.fromId(Codicon.agent.id),
        ToolDataSource.Internal,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        new MockContextKeyService()
    );

    private readonly _onDidInvokeTool = this._register(new Emitter<IToolInvokedEvent>());

    private readonly _registeredToolIds = new Set<string>();
    private readonly _registeredToolSetNames = new Set<string>();
    private readonly _toolSetTools = new Map<string, IToolData[]>();

    constructor() {
        super();
    }

    readonly onDidChangeTools: Event<void> = Event.None;
    readonly onDidPrepareToolCallBecomeUnresponsive: Event<{ sessionResource: URI; toolData: IToolData }> = Event.None;
    readonly onDidInvokeTool = this._onDidInvokeTool.event;

    fireOnDidInvokeTool(event: IToolInvokedEvent): void {
        this._onDidInvokeTool.fire(event);
    }

    registerToolData(_toolData: IToolData): IDisposable {
        return Disposable.None;
    }

    resetToolAutoConfirmation(): void {}

    getToolPostExecutionAutoConfirmation(_toolId: string): 'workspace' | 'profile' | 'session' | 'never' {
        return 'never';
    }

    resetToolPostExecutionAutoConfirmation(): void {}

    flushToolUpdates(): void {}

    cancelToolCallsForRequest(_requestId: string): void {}

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setToolAutoConfirmation(_toolId: string, _scope: any): void {}

    getToolAutoConfirmation(_toolId: string): 'never' {
        return 'never';
    }

    registerToolImplementation(_name: string, _tool: IToolImpl): IDisposable {
        return Disposable.None;
    }

    registerTool(_toolData: IToolData, _tool: IToolImpl): IDisposable {
        return Disposable.None;
    }

    getTools(): Iterable<IToolData> {
        return [];
    }

    getAllToolsIncludingDisabled(): Iterable<IToolData> {
        return [];
    }

    addRegisteredToolId(id: string): void {
        this._registeredToolIds.add(id);
    }

    getTool(id: string): IToolData | undefined {
        if (this._registeredToolIds.has(id)) {
            return { id, source: ToolDataSource.Internal, displayName: id, modelDescription: id };
        }
        return undefined;
    }

    observeTools(): IObservable<readonly IToolData[]> {
        return constObservable([]);
    }

    getToolByName(_name: string): IToolData | undefined {
        return undefined;
    }

    acceptProgress(_sessionId: string | undefined, _callId: string, _progress: IProgressStep): void {}

    invokeTool(
        _dto: IToolInvocation,
        _countTokens: CountTokensCallback,
        _token: CancellationToken
    ): Promise<IToolResult> {
        return Promise.resolve({ content: [{ kind: 'text', value: 'result' }] });
    }

    beginToolCall(_options: IBeginToolCallOptions): IChatToolInvocation | undefined {
        // Mock implementation - return undefined
        return undefined;
    }

    async updateToolStream(_toolCallId: string, _partialInput: unknown, _token: CancellationToken): Promise<void> {
        // Mock implementation - do nothing
    }

    toolSets: IObservable<readonly IToolSet[]> = constObservable([]);

    getToolSetsForModel(_model: ILanguageModelChatMetadata | undefined, _reader?: IReader): Iterable<IToolSet> {
        return [];
    }

    addRegisteredToolSetName(name: string, tools?: IToolData[]): void {
        this._registeredToolSetNames.add(name);
        if (tools) {
            this._toolSetTools.set(name, tools);
        }
    }

    getToolSetByName(name: string): IToolSet | undefined {
        if (this._registeredToolSetNames.has(name)) {
            const tools = this._toolSetTools.get(name) ?? [];
            return {
                id: name,
                referenceName: name,
                icon: ThemeIcon.fromId(Codicon.tools.id),
                source: ToolDataSource.Internal,
                getTools: () => tools
            };
        }
        return undefined;
    }

    getToolSet(_id: string): IToolSet | undefined {
        return undefined;
    }

    createToolSet(): ToolSet & IDisposable {
        throw new Error('Method not implemented.');
    }

    toToolAndToolSetEnablementMap(_toolOrToolSetNames: readonly string[]): ToolAndToolSetEnablementMap {
        throw new Error('Method not implemented.');
    }

    toToolReferences(_variableReferences: readonly IVariableReference[]): ChatRequestToolReferenceEntry[] {
        throw new Error('Method not implemented.');
    }

    getFullReferenceNames(): Iterable<string> {
        throw new Error('Method not implemented.');
    }

    getToolByFullReferenceName(_qualifiedName: string): IToolData | IToolSet | undefined {
        throw new Error('Method not implemented.');
    }

    getFullReferenceName(_tool: IToolData | IToolSet, _set?: IToolSet): string {
        throw new Error('Method not implemented.');
    }

    createFullReferenceNameResolver(): (tool: IToolData | IToolSet, toolSet?: IToolSet) => string {
        throw new Error('Method not implemented.');
    }

    getFullReferenceNameMap(): Map<IToolData | IToolSet, string> {
        throw new Error('Method not implemented.');
    }

    toFullReferenceNames(_map: ToolAndToolSetEnablementMap): string[] {
        throw new Error('Method not implemented.');
    }

    getDeprecatedFullReferenceNames(): Map<string, Set<string>> {
        throw new Error('Method not implemented.');
    }
}
