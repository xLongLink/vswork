/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { asPromise, DeferredPromise, timeout } from '@vswork/core/common/async.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { upcastDeepPartial, upcastPartial } from '@vswork/core/tests/common/mock.js';
import { runWithFakedTimers } from '@vswork/core/tests/common/timeTravelScheduler.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { NullLogService } from '@vswork/platform/log/common/log.js';

import { IDebugSession, IInstructionBreakpoint, IStackFrame } from '../../../../src/contrib/debug/common/debug.js';
import {
    DebugModel,
    ExceptionBreakpoint,
    FunctionBreakpoint,
    Thread
} from '../../../../src/contrib/debug/common/debugModel.js';
import { ITextFileService } from '../../../../src/services/textfile/common/textfiles.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';
import { MockDebugStorage } from './mockDebug.js';

suite('DebugModel', () => {
    const store = ensureNoDisposablesAreLeakedInTestSuite();

    suite('FunctionBreakpoint', () => {
        test('Id is saved', () => {
            const fbp = new FunctionBreakpoint({
                name: 'function',
                enabled: true,
                hitCondition: 'hit condition',
                condition: 'condition',
                logMessage: 'log message'
            });
            const strigified = JSON.stringify(fbp);
            const parsed: unknown = JSON.parse(strigified);
            assert.ok(parsed && typeof parsed === 'object' && 'id' in parsed);
            assert.equal(parsed.id, fbp.getId());
        });
    });

    suite('InstructionBreakpoint', () => {
        function createModel(disposable: DisposableStore): DebugModel {
            const storage = disposable.add(new TestStorageService());
            const model = new DebugModel(
                disposable.add(new MockDebugStorage(storage)),
                upcastPartial<ITextFileService>({ isDirty: (_: unknown) => false }),
                undefined!,
                new NullLogService()
            );
            disposable.add(model);
            return model;
        }

        // Regression test for microsoft/vscode#289678: if the debug adapter hands
        // out a new `instructionReference` for the same memory location (e.g.
        // after a symbol reload or certain stepping operations), removal by
        // reference+offset must still succeed when the caller supplies the
        // resolved address.
        test('removeInstructionBreakpoints prefers address match when instructionReference has changed', () => {
            const disposable = store.add(new DisposableStore());
            const model = createModel(disposable);
            const address = BigInt(0x1000);
            model.addInstructionBreakpoint({
                instructionReference: 'oldRef',
                offset: 0,
                address,
                canPersist: false,
                enabled: true,
                hitCondition: undefined,
                condition: undefined,
                logMessage: undefined
            });

            assert.strictEqual(model.getInstructionBreakpoints().length, 1);

            // Simulate the disassembly view asking for removal after the
            // debug adapter handed out a new instruction reference.
            model.removeInstructionBreakpoints('newRef', 0, address);

            assert.strictEqual(model.getInstructionBreakpoints().length, 0);
        });

        test('removeInstructionBreakpoints falls back to instructionReference+offset when address not supplied', () => {
            const disposable = store.add(new DisposableStore());
            const model = createModel(disposable);
            model.addInstructionBreakpoint({
                instructionReference: 'ref',
                offset: 4,
                address: BigInt(0x2000),
                canPersist: false,
                enabled: true,
                hitCondition: undefined,
                condition: undefined,
                logMessage: undefined
            });

            // Non-matching reference leaves the breakpoint in place.
            model.removeInstructionBreakpoints('other', 4);
            assert.strictEqual(model.getInstructionBreakpoints().length, 1);

            // Matching reference+offset removes it.
            model.removeInstructionBreakpoints('ref', 4);
            assert.strictEqual(model.getInstructionBreakpoints().length, 0);
        });

        test('removeInstructionBreakpoints with only address removes the matching entry and leaves others', () => {
            const disposable = store.add(new DisposableStore());
            const model = createModel(disposable);
            const keep: IInstructionBreakpoint[] = [];

            model.addInstructionBreakpoint({
                instructionReference: 'refA',
                offset: 0,
                address: BigInt(0x3000),
                canPersist: false,
                enabled: true,
                hitCondition: undefined,
                condition: undefined,
                logMessage: undefined
            });
            model.addInstructionBreakpoint({
                instructionReference: 'refB',
                offset: 0,
                address: BigInt(0x4000),
                canPersist: false,
                enabled: true,
                hitCondition: undefined,
                condition: undefined,
                logMessage: undefined
            });

            model.removeInstructionBreakpoints(undefined, undefined, BigInt(0x3000));

            const remaining = model.getInstructionBreakpoints();
            assert.strictEqual(remaining.length, 1);
            assert.strictEqual(remaining[0].address, BigInt(0x4000));
            keep.push(...remaining);
            assert.strictEqual(keep.length, 1);
        });
    });

    suite('ExceptionBreakpoint', () => {
        test('Restored matches new', () => {
            const ebp = new ExceptionBreakpoint(
                {
                    conditionDescription: 'condition description',
                    description: 'description',
                    filter: 'condition',
                    label: 'label',
                    supportsCondition: true,
                    enabled: true
                },
                'id'
            );
            const strigified = JSON.stringify(ebp);
            const parsed: unknown = JSON.parse(strigified);
            function isExceptionBreakpoint(value: unknown): value is ReturnType<ExceptionBreakpoint['toJSON']> {
                return (
                    !!value &&
                    typeof value === 'object' &&
                    'filter' in value &&
                    typeof value.filter === 'string' &&
                    'label' in value &&
                    typeof value.label === 'string' &&
                    'supportsCondition' in value &&
                    typeof value.supportsCondition === 'boolean' &&
                    'description' in value &&
                    typeof value.description === 'string' &&
                    'conditionDescription' in value &&
                    typeof value.conditionDescription === 'string' &&
                    'id' in value &&
                    typeof value.id === 'string'
                );
            }
            assert.ok(isExceptionBreakpoint(parsed));
            const newEbp = new ExceptionBreakpoint(parsed);
            assert.ok(ebp.matches(newEbp));
        });
    });

    suite('DebugModel', () => {
        test('refreshTopOfCallstack notifies when a repeated stop confirms the stack is complete without changing frames', async () => {
            await runWithFakedTimers({}, async () => {
                const frame = upcastPartial<IStackFrame>({});
                const fakeThread = upcastPartial<Thread>({
                    session: upcastDeepPartial<IDebugSession>({
                        capabilities: { supportsDelayedStackTraceLoading: true }
                    }),
                    getCallStack: () => [frame],
                    getStaleCallStack: () => [frame],
                    reachedEndOfCallStack: false,
                    fetchCallStack: (levels: number) =>
                        asPromise(() => {
                            if (levels > 1) {
                                fakeThread.reachedEndOfCallStack = true;
                            }
                        }),
                    getId: () => '1'
                });

                const disposable = new DisposableStore();
                const storage = disposable.add(new TestStorageService());
                const model = new DebugModel(
                    disposable.add(new MockDebugStorage(storage)),
                    upcastPartial<ITextFileService>({ isDirty: (_: unknown) => false }),
                    undefined!,
                    new NullLogService()
                );
                disposable.add(model);

                let callStackChangeCount = 0;
                disposable.add(model.onDidChangeCallStack(() => callStackChangeCount++));
                const refresh = model.refreshTopOfCallstack(fakeThread);
                await refresh.topCallStack;
                assert.strictEqual(callStackChangeCount, 1);

                // Match the 420 ms delay hard-coded in refreshTopOfCallstack before it fetches the rest of the stack.
                await timeout(420);
                await refresh.wholeCallStack;
                assert.strictEqual(callStackChangeCount, 2);

                disposable.dispose();
            });
        });

        test('refreshTopOfCallstack resolves all returned promises when called multiple times', async () => {
            return runWithFakedTimers({}, async () => {
                const topFrameDeferred = new DeferredPromise<void>();
                const wholeStackDeferred = new DeferredPromise<void>();
                const fakeThread = upcastPartial<Thread>({
                    session: upcastDeepPartial<IDebugSession>({
                        capabilities: { supportsDelayedStackTraceLoading: true }
                    }),
                    getCallStack: () => [],
                    getStaleCallStack: () => [],
                    fetchCallStack: (levels: number) => (levels === 1 ? topFrameDeferred.p : wholeStackDeferred.p),
                    getId: () => '1'
                });

                const disposable = new DisposableStore();
                const storage = disposable.add(new TestStorageService());
                const model = new DebugModel(
                    disposable.add(new MockDebugStorage(storage)),
                    upcastPartial<ITextFileService>({ isDirty: (_e: unknown) => false }),
                    undefined!,
                    new NullLogService()
                );
                disposable.add(model);

                let top1Resolved = false;
                let whole1Resolved = false;
                let top2Resolved = false;
                let whole2Resolved = false;
                const result1 = model.refreshTopOfCallstack(fakeThread);
                result1.topCallStack.then(() => (top1Resolved = true)).catch(onUnexpectedError);
                result1.wholeCallStack.then(() => (whole1Resolved = true)).catch(onUnexpectedError);

                const result2 = model.refreshTopOfCallstack(fakeThread);
                result2.topCallStack.then(() => (top2Resolved = true)).catch(onUnexpectedError);
                result2.wholeCallStack.then(() => (whole2Resolved = true)).catch(onUnexpectedError);

                assert.ok(!top1Resolved);
                assert.ok(!whole1Resolved);
                assert.ok(!top2Resolved);
                assert.ok(!whole2Resolved);

                await topFrameDeferred.complete();
                await result1.topCallStack;
                await result2.topCallStack;
                assert.ok(!whole1Resolved);
                assert.ok(!whole2Resolved);

                await wholeStackDeferred.complete();
                await result1.wholeCallStack;
                await result2.wholeCallStack;

                disposable.dispose();
            });
        });
    });
});
