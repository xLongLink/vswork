/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise } from '@vswork/core/common/async.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Event } from '@vswork/core/common/event.js';
import { URI as uri } from '@vswork/core/common/uri.js';
import { IPosition, Position } from '@vswork/editor/common/core/position.js';
import { ITextModel } from '@vswork/editor/common/model.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';
import { IStorageService } from '@vswork/platform/storage/common/storage.js';
import { IWorkspaceFolder } from '@vswork/platform/workspace/common/workspace.js';

import { AbstractDebugAdapter } from '../../../../src/contrib/debug/common/abstractDebugAdapter.js';
import {
    AdapterEndEvent,
    IAdapterManager,
    IBreakpoint,
    IBreakpointData,
    IBreakpointUpdateData,
    IConfig,
    IConfigurationManager,
    IDataBreakpoint,
    IDataBreakpointInfoResponse,
    IDebugger,
    IDebugLocationReferenced,
    IDebugModel,
    IDebugService,
    IDebugSession,
    IDebugSessionOptions,
    IExceptionBreakpoint,
    IExceptionInfo,
    IFunctionBreakpoint,
    IInstructionBreakpoint,
    ILaunch,
    IMemoryRegion,
    INewReplElementData,
    IRawModelUpdate,
    IRawStoppedDetails,
    IReplElement,
    IStackFrame,
    IThread,
    IViewModel,
    LoadedSourceEvent,
    State
} from '../../../../src/contrib/debug/common/debug.js';
import { DebugCompoundRoot } from '../../../../src/contrib/debug/common/debugCompoundRoot.js';
import { IInstructionBreakpointOptions } from '../../../../src/contrib/debug/common/debugModel.js';
import { Source } from '../../../../src/contrib/debug/common/debugSource.js';
import { DebugStorage } from '../../../../src/contrib/debug/common/debugStorage.js';

export class MockDebugService implements IDebugService {
    _serviceBrand: undefined;

    get state(): State {
        throw new Error('not implemented');
    }

    get onWillNewSession(): Event<IDebugSession> {
        throw new Error('not implemented');
    }

    get onDidNewSession(): Event<IDebugSession> {
        throw new Error('not implemented');
    }

    get onDidEndSession(): Event<{ session: IDebugSession; restart: boolean }> {
        throw new Error('not implemented');
    }

    get onDidChangeState(): Event<State> {
        throw new Error('not implemented');
    }

    getConfigurationManager(): IConfigurationManager {
        throw new Error('not implemented');
    }

    getAdapterManager(): IAdapterManager {
        throw new Error('Method not implemented.');
    }

    canSetBreakpointsIn(_model: ITextModel): boolean {
        throw new Error('Method not implemented.');
    }

    focusStackFrame(_focusedStackFrame: IStackFrame): Promise<void> {
        throw new Error('not implemented');
    }

    sendAllBreakpoints(_session?: IDebugSession): Promise<void> {
        throw new Error('not implemented');
    }

    sendBreakpoints(_modelUri: uri, _sourceModified?: boolean, _session?: IDebugSession): Promise<void> {
        throw new Error('not implemented');
    }

    addBreakpoints(_uri: uri, _rawBreakpoints: IBreakpointData[]): Promise<IBreakpoint[]> {
        throw new Error('not implemented');
    }

    updateBreakpoints(
        _uri: uri,
        _data: Map<string, IBreakpointUpdateData>,
        _sendOnResourceSaved: boolean
    ): Promise<void> {
        throw new Error('not implemented');
    }

    enableOrDisableBreakpoints(_enabled: boolean): Promise<void> {
        throw new Error('not implemented');
    }

    setBreakpointsActivated(): Promise<void> {
        throw new Error('not implemented');
    }

    removeBreakpoints(): Promise<void> {
        throw new Error('not implemented');
    }

    addInstructionBreakpoint(_opts: IInstructionBreakpointOptions): Promise<void> {
        throw new Error('Method not implemented.');
    }

    removeInstructionBreakpoints(_address?: string): Promise<void> {
        throw new Error('Method not implemented.');
    }

    setExceptionBreakpointCondition(_breakpoint: IExceptionBreakpoint, _condition: string): Promise<void> {
        throw new Error('Method not implemented.');
    }

    setExceptionBreakpointsForSession(
        _session: IDebugSession,
        _data: DebugProtocol.ExceptionBreakpointsFilter[]
    ): void {
        throw new Error('Method not implemented.');
    }

    addFunctionBreakpoint(): void {}

    moveWatchExpression(_id: string, _position: number): void {}

    updateFunctionBreakpoint(
        _id: string,
        _update: { name?: string; hitCondition?: string; condition?: string }
    ): Promise<void> {
        throw new Error('not implemented');
    }

    removeFunctionBreakpoints(_id?: string): Promise<void> {
        throw new Error('not implemented');
    }

    addDataBreakpoint(): Promise<void> {
        throw new Error('Method not implemented.');
    }

    updateDataBreakpoint(_id: string, _update: { hitCondition?: string; condition?: string }): Promise<void> {
        throw new Error('not implemented');
    }

    removeDataBreakpoints(_id?: string): Promise<void> {
        throw new Error('Method not implemented.');
    }

    addReplExpression(_name: string): Promise<void> {
        throw new Error('not implemented');
    }

    removeReplExpressions(): void {}

    addWatchExpression(_name?: string): Promise<void> {
        throw new Error('not implemented');
    }

    renameWatchExpression(_id: string, _newName: string): Promise<void> {
        throw new Error('not implemented');
    }

    removeWatchExpressions(_id?: string): void {}

    startDebugging(
        _launch: ILaunch,
        _configOrName?: IConfig | string,
        _options?: IDebugSessionOptions
    ): Promise<boolean> {
        return Promise.resolve(true);
    }

    restartSession(): Promise<void> {
        throw new Error('not implemented');
    }

    stopSession(): Promise<void> {
        throw new Error('not implemented');
    }

    getModel(): IDebugModel {
        throw new Error('not implemented');
    }

    getViewModel(): IViewModel {
        throw new Error('not implemented');
    }

    sourceIsNotAvailable(_uri: uri): void {}

    tryToAutoFocusStackFrame(_thread: IThread): Promise<void> {
        throw new Error('not implemented');
    }

    runTo(_uri: uri, _lineNumber: number, _column?: number): Promise<void> {
        throw new Error('Method not implemented.');
    }
}

export class MockSession implements IDebugSession {
    readonly suppressDebugToolbar = false;
    readonly suppressDebugStatusbar = false;
    readonly suppressDebugView = false;
    readonly autoExpandLazyVariables = false;

    dispose(): void {}

    getMemory(_memoryReference: string): IMemoryRegion {
        throw new Error('Method not implemented.');
    }

    get onDidInvalidateMemory(): Event<DebugProtocol.MemoryEvent> {
        throw new Error('Not implemented');
    }

    readMemory(
        _memoryReference: string,
        _offset: number,
        _count: number
    ): Promise<DebugProtocol.ReadMemoryResponse | undefined> {
        throw new Error('Method not implemented.');
    }

    writeMemory(
        _memoryReference: string,
        _offset: number,
        _data: string,
        _allowPartial?: boolean
    ): Promise<DebugProtocol.WriteMemoryResponse | undefined> {
        throw new Error('Method not implemented.');
    }

    cancelCorrelatedTestRun(): void {}

    get compoundRoot(): DebugCompoundRoot | undefined {
        return undefined;
    }

    get saveBeforeRestart(): boolean {
        return true;
    }

    get isSimpleUI(): boolean {
        return false;
    }

    get lifecycleManagedByParent(): boolean {
        return false;
    }

    stepInTargets(_frameId: number): Promise<{ id: number; label: string }[]> {
        throw new Error('Method not implemented.');
    }

    cancel(_progressId: string): Promise<DebugProtocol.CancelResponse> {
        throw new Error('Method not implemented.');
    }

    breakpointsLocations(_uri: uri, _lineNumber: number): Promise<IPosition[]> {
        throw new Error('Method not implemented.');
    }

    dataBytesBreakpointInfo(_address: string, _bytes: number): Promise<IDataBreakpointInfoResponse | undefined> {
        throw new Error('Method not implemented.');
    }

    dataBreakpointInfo(
        _name: string,
        _variablesReference?: number,
        _frameId?: number
    ): Promise<{ dataId: string | null; description: string; canPersist?: boolean | undefined } | undefined> {
        throw new Error('Method not implemented.');
    }

    sendDataBreakpoints(_dbps: IDataBreakpoint[]): Promise<void> {
        throw new Error('Method not implemented.');
    }

    subId: string | undefined;

    get compact(): boolean {
        return false;
    }

    setSubId(_subId: string | undefined): void {
        throw new Error('Method not implemented.');
    }

    get parentSession(): IDebugSession | undefined {
        return undefined;
    }

    getReplElements(): IReplElement[] {
        return [];
    }

    hasSeparateRepl(): boolean {
        return true;
    }

    removeReplExpressions(): void {}
    get onDidChangeReplElements(): Event<IReplElement | undefined> {
        throw new Error('not implemented');
    }

    addReplExpression(_stackFrame: IStackFrame, _name: string): Promise<void> {
        return Promise.resolve(undefined);
    }

    appendToRepl(_data: INewReplElementData): void {}

    configuration: IConfig = { type: 'mock', name: 'mock', request: 'launch' };
    unresolvedConfiguration: IConfig = { type: 'mock', name: 'mock', request: 'launch' };
    state = State.Stopped;
    root!: IWorkspaceFolder;
    capabilities: DebugProtocol.Capabilities = {};

    getId(): string {
        return 'mock';
    }

    getLabel(): string {
        return 'mockname';
    }

    get name(): string {
        return 'mockname';
    }

    setName(_name: string): void {
        throw new Error('not implemented');
    }

    getSourceForUri(_modelUri: uri): Source {
        throw new Error('not implemented');
    }

    getThread(_threadId: number): IThread {
        throw new Error('not implemented');
    }

    getStoppedDetails(): IRawStoppedDetails {
        throw new Error('not implemented');
    }

    get onDidCustomEvent(): Event<DebugProtocol.Event> {
        throw new Error('not implemented');
    }

    get onDidLoadedSource(): Event<LoadedSourceEvent> {
        throw new Error('not implemented');
    }

    get onDidChangeState(): Event<void> {
        throw new Error('not implemented');
    }

    get onDidEndAdapter(): Event<AdapterEndEvent | undefined> {
        throw new Error('not implemented');
    }

    get onDidChangeName(): Event<string> {
        throw new Error('not implemented');
    }

    get onDidProgressStart(): Event<DebugProtocol.ProgressStartEvent> {
        throw new Error('not implemented');
    }

    get onDidProgressUpdate(): Event<DebugProtocol.ProgressUpdateEvent> {
        throw new Error('not implemented');
    }

    get onDidProgressEnd(): Event<DebugProtocol.ProgressEndEvent> {
        throw new Error('not implemented');
    }

    setConfiguration(_configuration: { resolved: IConfig; unresolved: IConfig }) {}

    getAllThreads(): IThread[] {
        return [];
    }

    getSource(_raw: DebugProtocol.Source): Source {
        throw new Error('not implemented');
    }

    getLoadedSources(): Promise<Source[]> {
        return Promise.resolve([]);
    }

    completions(
        _frameId: number,
        _threadId: number,
        _text: string,
        _position: Position
    ): Promise<DebugProtocol.CompletionsResponse> {
        throw new Error('not implemented');
    }

    clearThreads(_removeThreads: boolean, _reference?: number): void {}

    rawUpdate(_data: IRawModelUpdate): void {}

    initialize(_dbgr: IDebugger): Promise<void> {
        throw new Error('Method not implemented.');
    }
    launchOrAttach(_config: IConfig): Promise<void> {
        throw new Error('Method not implemented.');
    }
    restart(): Promise<void> {
        throw new Error('Method not implemented.');
    }
    sendBreakpoints(_modelUri: uri, _bpts: IBreakpoint[], _sourceModified: boolean): Promise<void> {
        throw new Error('Method not implemented.');
    }
    sendFunctionBreakpoints(_fbps: IFunctionBreakpoint[]): Promise<void> {
        throw new Error('Method not implemented.');
    }
    sendExceptionBreakpoints(_exbpts: IExceptionBreakpoint[]): Promise<void> {
        throw new Error('Method not implemented.');
    }
    sendInstructionBreakpoints(_dbps: IInstructionBreakpoint[]): Promise<void> {
        throw new Error('Method not implemented.');
    }
    getDebugProtocolBreakpoint(_breakpointId: string): DebugProtocol.Breakpoint | undefined {
        throw new Error('Method not implemented.');
    }
    customRequest(_request: string, _args: unknown): Promise<DebugProtocol.Response> {
        throw new Error('Method not implemented.');
    }
    stackTrace(
        _threadId: number,
        _startFrame: number,
        _levels: number,
        _token: CancellationToken
    ): Promise<DebugProtocol.StackTraceResponse> {
        throw new Error('Method not implemented.');
    }
    exceptionInfo(_threadId: number): Promise<IExceptionInfo> {
        throw new Error('Method not implemented.');
    }
    scopes(_frameId: number): Promise<DebugProtocol.ScopesResponse> {
        throw new Error('Method not implemented.');
    }
    variables(
        _variablesReference: number,
        _threadId: number | undefined,
        _filter: 'indexed' | 'named',
        _start: number,
        _count: number
    ): Promise<DebugProtocol.VariablesResponse> {
        throw new Error('Method not implemented.');
    }
    evaluate(_expression: string, _frameId: number, _context?: string): Promise<DebugProtocol.EvaluateResponse> {
        throw new Error('Method not implemented.');
    }
    restartFrame(_frameId: number, _threadId: number): Promise<void> {
        throw new Error('Method not implemented.');
    }
    next(_threadId: number, _granularity?: DebugProtocol.SteppingGranularity): Promise<void> {
        throw new Error('Method not implemented.');
    }
    stepIn(_threadId: number, _targetId?: number, _granularity?: DebugProtocol.SteppingGranularity): Promise<void> {
        throw new Error('Method not implemented.');
    }
    stepOut(_threadId: number, _granularity?: DebugProtocol.SteppingGranularity): Promise<void> {
        throw new Error('Method not implemented.');
    }
    stepBack(_threadId: number, _granularity?: DebugProtocol.SteppingGranularity): Promise<void> {
        throw new Error('Method not implemented.');
    }
    continue(_threadId: number): Promise<void> {
        throw new Error('Method not implemented.');
    }
    reverseContinue(_threadId: number): Promise<void> {
        throw new Error('Method not implemented.');
    }
    pause(_threadId: number): Promise<void> {
        throw new Error('Method not implemented.');
    }
    terminateThreads(_threadIds: number[]): Promise<void> {
        throw new Error('Method not implemented.');
    }
    setVariable(
        _variablesReference: number,
        _name: string,
        _value: string
    ): Promise<DebugProtocol.SetVariableResponse> {
        throw new Error('Method not implemented.');
    }
    setExpression(
        _frameId: number,
        _expression: string,
        _value: string
    ): Promise<DebugProtocol.SetExpressionResponse | undefined> {
        throw new Error('Method not implemented.');
    }
    loadSource(_resource: uri): Promise<DebugProtocol.SourceResponse> {
        throw new Error('Method not implemented.');
    }
    disassemble(
        _memoryReference: string,
        _offset: number,
        _instructionOffset: number,
        _instructionCount: number
    ): Promise<DebugProtocol.DisassembledInstruction[] | undefined> {
        throw new Error('Method not implemented.');
    }

    terminate(_restart = false): Promise<void> {
        throw new Error('Method not implemented.');
    }
    disconnect(_restart = false): Promise<void> {
        throw new Error('Method not implemented.');
    }

    gotoTargets(
        _source: DebugProtocol.Source,
        _line: number,
        _column?: number
    ): Promise<DebugProtocol.GotoTargetsResponse> {
        throw new Error('Method not implemented.');
    }
    goto(_threadId: number, _targetId: number): Promise<DebugProtocol.GotoResponse> {
        throw new Error('Method not implemented.');
    }
    resolveLocationReference(_locationReference: number): Promise<IDebugLocationReferenced> {
        throw new Error('Method not implemented.');
    }
}

export class MockRawSession {
    capabilities: DebugProtocol.Capabilities = {};
    disconnected = false;
    sessionLengthInSeconds: number = 0;

    readyForBreakpoints = true;
    emittedStopped = true;

    getLengthInSeconds(): number {
        return 100;
    }

    stackTrace(_args: DebugProtocol.StackTraceArguments): Promise<DebugProtocol.StackTraceResponse> {
        return Promise.resolve({
            seq: 1,
            type: 'response',
            request_seq: 1,
            success: true,
            command: 'stackTrace',
            body: { stackFrames: [{ id: 1, name: 'mock', line: 5, column: 6 }] }
        });
    }

    exceptionInfo(_args: DebugProtocol.ExceptionInfoArguments): Promise<DebugProtocol.ExceptionInfoResponse> {
        throw new Error('not implemented');
    }

    launchOrAttach(_args: IConfig): Promise<DebugProtocol.Response> {
        throw new Error('not implemented');
    }

    scopes(_args: DebugProtocol.ScopesArguments): Promise<DebugProtocol.ScopesResponse> {
        throw new Error('not implemented');
    }

    variables(_args: DebugProtocol.VariablesArguments): Promise<DebugProtocol.VariablesResponse> {
        throw new Error('not implemented');
    }

    evaluate(_args: DebugProtocol.EvaluateArguments): Promise<DebugProtocol.EvaluateResponse> {
        return Promise.resolve(null!);
    }

    custom(_request: string, _args: unknown): Promise<DebugProtocol.Response> {
        throw new Error('not implemented');
    }

    terminate(_restart = false): Promise<DebugProtocol.TerminateResponse> {
        throw new Error('not implemented');
    }

    disconnect(): Promise<void> {
        throw new Error('not implemented');
    }

    threads(): Promise<DebugProtocol.ThreadsResponse> {
        throw new Error('not implemented');
    }

    stepIn(_args: DebugProtocol.StepInArguments): Promise<DebugProtocol.StepInResponse> {
        throw new Error('not implemented');
    }

    stepOut(_args: DebugProtocol.StepOutArguments): Promise<DebugProtocol.StepOutResponse> {
        throw new Error('not implemented');
    }

    stepBack(_args: DebugProtocol.StepBackArguments): Promise<DebugProtocol.StepBackResponse> {
        throw new Error('not implemented');
    }

    continue(_args: DebugProtocol.ContinueArguments): Promise<DebugProtocol.ContinueResponse> {
        throw new Error('not implemented');
    }

    reverseContinue(_args: DebugProtocol.ReverseContinueArguments): Promise<DebugProtocol.ReverseContinueResponse> {
        throw new Error('not implemented');
    }

    pause(_args: DebugProtocol.PauseArguments): Promise<DebugProtocol.PauseResponse> {
        throw new Error('not implemented');
    }

    terminateThreads(_args: DebugProtocol.TerminateThreadsArguments): Promise<DebugProtocol.TerminateThreadsResponse> {
        throw new Error('not implemented');
    }

    setVariable(_args: DebugProtocol.SetVariableArguments): Promise<DebugProtocol.SetVariableResponse> {
        throw new Error('not implemented');
    }

    restartFrame(_args: DebugProtocol.RestartFrameArguments): Promise<DebugProtocol.RestartFrameResponse> {
        throw new Error('not implemented');
    }

    completions(_args: DebugProtocol.CompletionsArguments): Promise<DebugProtocol.CompletionsResponse> {
        throw new Error('not implemented');
    }

    next(_args: DebugProtocol.NextArguments): Promise<DebugProtocol.NextResponse> {
        throw new Error('not implemented');
    }

    source(_args: DebugProtocol.SourceArguments): Promise<DebugProtocol.SourceResponse> {
        throw new Error('not implemented');
    }

    loadedSources(_args: DebugProtocol.LoadedSourcesArguments): Promise<DebugProtocol.LoadedSourcesResponse> {
        throw new Error('not implemented');
    }

    setBreakpoints(_args: DebugProtocol.SetBreakpointsArguments): Promise<DebugProtocol.SetBreakpointsResponse> {
        throw new Error('not implemented');
    }

    setFunctionBreakpoints(
        _args: DebugProtocol.SetFunctionBreakpointsArguments
    ): Promise<DebugProtocol.SetFunctionBreakpointsResponse> {
        throw new Error('not implemented');
    }

    setExceptionBreakpoints(
        _args: DebugProtocol.SetExceptionBreakpointsArguments
    ): Promise<DebugProtocol.SetExceptionBreakpointsResponse> {
        throw new Error('not implemented');
    }

    readonly onDidStop: Event<DebugProtocol.StoppedEvent> = null!;
}

export class MockDebugAdapter extends AbstractDebugAdapter {
    private seq = 0;

    private pendingResponses = new Map<string, DeferredPromise<DebugProtocol.Response>>();

    startSession(): Promise<void> {
        return Promise.resolve();
    }

    stopSession(): Promise<void> {
        return Promise.resolve();
    }

    sendMessage(message: DebugProtocol.ProtocolMessage): void {
        if (message.type === 'request') {
            setTimeout(() => {
                const request = message as DebugProtocol.Request;
                switch (request.command) {
                    case 'evaluate': {
                        const args: unknown = request.arguments;
                        if (
                            !args ||
                            typeof args !== 'object' ||
                            !('expression' in args) ||
                            typeof args.expression !== 'string'
                        )
                            throw new Error('Invalid evaluate request');
                        this.evaluate(request, { ...args, expression: args.expression });
                        return;
                    }
                }
                this.sendResponseBody(request, {});
            }, 0);
        } else if (message.type === 'response') {
            const response = message as DebugProtocol.Response;
            if (this.pendingResponses.has(response.command)) {
                void this.pendingResponses.get(response.command)!.complete(response);
            }
        }
    }

    sendResponseBody(request: DebugProtocol.Request, body: unknown) {
        const response: DebugProtocol.Response = {
            seq: ++this.seq,
            type: 'response',
            request_seq: request.seq,
            command: request.command,
            success: true,
            body
        };
        this.acceptMessage(response);
    }

    sendEventBody(event: string, body: unknown) {
        const response: DebugProtocol.Event = { seq: ++this.seq, type: 'event', event, body };
        this.acceptMessage(response);
    }

    waitForResponseFromClient(command: string): Promise<DebugProtocol.Response> {
        const deferred = new DeferredPromise<DebugProtocol.Response>();
        if (this.pendingResponses.has(command)) {
            return this.pendingResponses.get(command)!.p;
        }

        this.pendingResponses.set(command, deferred);
        return deferred.p;
    }

    sendRequestBody(command: string, args: unknown) {
        const response: DebugProtocol.Request = { seq: ++this.seq, type: 'request', command, arguments: args };
        this.acceptMessage(response);
    }

    evaluate(request: DebugProtocol.Request, args: DebugProtocol.EvaluateArguments) {
        if (args.expression.indexOf('before.') === 0) {
            this.sendEventBody('output', { output: args.expression });
        }

        this.sendResponseBody(request, { result: '=' + args.expression, variablesReference: 0 });

        if (args.expression.indexOf('after.') === 0) {
            this.sendEventBody('output', { output: args.expression });
        }
    }
}

export class MockDebugStorage extends DebugStorage {
    constructor(storageService: IStorageService) {
        super(storageService, undefined!, undefined!, new NullLogService());
    }
}
