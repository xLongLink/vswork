/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import * as path from 'path';
import { StringDecoder } from 'string_decoder';

import * as vscode from 'vscode';
import which from 'which';

import { ThrottledDelayer } from './utils/async';
import { getSafeNotificationMessage } from './utils/notification';

const enum Setting {
    Run = 'php.validate.run',
    Enable = 'php.validate.enable',
    ExecutablePath = 'php.validate.executablePath'
}

export class LineDecoder {
    private stringDecoder: StringDecoder;
    private remaining: string | null;

    constructor(encoding: BufferEncoding = 'utf8') {
        this.stringDecoder = new StringDecoder(encoding);
        this.remaining = null;
    }

    public write(buffer: Buffer): string[] {
        const result: string[] = [];
        const value = this.remaining
            ? this.remaining + this.stringDecoder.write(buffer)
            : this.stringDecoder.write(buffer);

        if (value.length < 1) {
            return result;
        }
        let start = 0;
        let ch: number;
        while (start < value.length && ((ch = value.charCodeAt(start)) === 13 || ch === 10)) {
            start++;
        }
        let idx = start;
        while (idx < value.length) {
            ch = value.charCodeAt(idx);
            if (ch === 13 || ch === 10) {
                result.push(value.substring(start, idx));
                idx++;
                while (idx < value.length && ((ch = value.charCodeAt(idx)) === 13 || ch === 10)) {
                    idx++;
                }
                start = idx;
            } else {
                idx++;
            }
        }
        this.remaining = start < value.length ? value.substr(start) : null;
        return result;
    }

    public end(): string | null {
        return this.remaining;
    }
}

type RunTrigger = 'onSave' | 'onType';

export default class PHPValidationProvider {
    private static MatchExpression: RegExp = /(?:(?:Parse|Fatal) error): (.*)(?: in )(.*?)(?: on line )(\d+)/;
    private static BufferArgs: string[] = ['-l', '-n', '-d', 'display_errors=On', '-d', 'log_errors=Off'];
    private static FileArgs: string[] = ['-l', '-n', '-d', 'display_errors=On', '-d', 'log_errors=Off', '-f'];

    private validationEnabled: boolean;
    private pauseValidation: boolean;
    private config: IPhpConfig | undefined;
    private loadConfigP: Promise<void>;

    private documentListener: vscode.Disposable | null = null;
    private diagnosticCollection?: vscode.DiagnosticCollection;
    private readonly delayers = new Map<string, ThrottledDelayer<void>>();

    constructor() {
        this.validationEnabled = true;
        this.pauseValidation = false;
        this.loadConfigP = this.loadConfiguration();
    }

    public activate(subscriptions: vscode.Disposable[]) {
        this.diagnosticCollection = vscode.languages.createDiagnosticCollection();
        subscriptions.push(this);
        subscriptions.push(
            vscode.workspace.onDidChangeConfiguration(() => (this.loadConfigP = this.loadConfiguration()))
        );

        vscode.workspace.onDidOpenTextDocument(
            (document) => this.triggerValidate(document).catch(console.error),
            undefined,
            subscriptions
        );
        vscode.workspace.onDidCloseTextDocument(
            (textDocument) => {
                this.diagnosticCollection!.delete(textDocument.uri);
                this.delayers.delete(textDocument.uri.toString());
            },
            null,
            subscriptions
        );
    }

    public dispose(): void {
        if (this.diagnosticCollection) {
            this.diagnosticCollection.clear();
            this.diagnosticCollection.dispose();
        }
        if (this.documentListener) {
            this.documentListener.dispose();
            this.documentListener = null;
        }
        this.cancelValidation();
    }

    private cancelValidation() {
        for (const delayer of this.delayers.values()) {
            delayer.cancel();
        }
        this.delayers.clear();
    }

    private async loadConfiguration(): Promise<void> {
        const section = vscode.workspace.getConfiguration();
        const oldExecutable = this.config?.executable;
        this.validationEnabled = section.get<boolean>(Setting.Enable, true);

        this.config = await getConfig();

        this.cancelValidation();
        if (this.pauseValidation) {
            this.pauseValidation = oldExecutable === this.config.executable;
        }
        if (this.documentListener) {
            this.documentListener.dispose();
            this.documentListener = null;
        }
        this.diagnosticCollection!.clear();
        if (this.validationEnabled) {
            if (this.config.trigger === 'onType') {
                this.documentListener = vscode.workspace.onDidChangeTextDocument((e) => {
                    this.triggerValidate(e.document).catch(console.error);
                });
            } else {
                this.documentListener = vscode.workspace.onDidSaveTextDocument(
                    (document) => this.triggerValidate(document).catch(console.error),
                    undefined
                );
            }
            // Configuration has changed. Reevaluate all documents.
            for (const document of vscode.workspace.textDocuments) {
                this.triggerValidate(document).catch(console.error);
            }
        }
    }

    private async triggerValidate(textDocument: vscode.TextDocument): Promise<void> {
        await this.loadConfigP;
        if (textDocument.languageId !== 'php' || this.pauseValidation || !this.validationEnabled) {
            return;
        }

        if (vscode.workspace.isTrusted) {
            const key = textDocument.uri.toString();
            let delayer = this.delayers.get(key);
            if (!delayer) {
                delayer = new ThrottledDelayer<void>(this.config?.trigger === 'onType' ? 250 : 0);
                this.delayers.set(key, delayer);
            }
            delayer.trigger(() => this.doValidate(textDocument)).catch(console.error);
        }
    }

    private doValidate(textDocument: vscode.TextDocument): Promise<void> {
        return new Promise<void>((resolve) => {
            const executable = this.config!.executable;
            if (!executable) {
                this.showErrorMessage(
                    vscode.l10n.t(
                        "Cannot validate since a PHP installation could not be found. Use the setting 'php.validate.executablePath' to configure the PHP executable."
                    )
                ).catch(console.error);
                this.pauseValidation = true;
                resolve();
                return;
            }

            if (!path.isAbsolute(executable)) {
                // executable should either be resolved to an absolute path or undefined.
                // This is just to be sure.
                return;
            }

            const decoder = new LineDecoder();
            const diagnostics: vscode.Diagnostic[] = [];
            const processLine = (line: string) => {
                const matches = line.match(PHPValidationProvider.MatchExpression);
                if (matches) {
                    const message = matches[1];
                    const line = parseInt(matches[3]) - 1;
                    const diagnostic: vscode.Diagnostic = new vscode.Diagnostic(
                        new vscode.Range(line, 0, line, 2 ** 31 - 1), // See https://github.com/microsoft/vscode/issues/80288#issuecomment-650636442 for discussion
                        message
                    );
                    diagnostics.push(diagnostic);
                }
            };

            const options =
                vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]
                    ? { cwd: vscode.workspace.workspaceFolders[0].uri.fsPath }
                    : undefined;
            let args: string[];
            if (this.config!.trigger === 'onSave') {
                args = PHPValidationProvider.FileArgs.slice(0);
                args.push(textDocument.fileName);
            } else {
                args = PHPValidationProvider.BufferArgs;
            }
            try {
                const childProcess = cp.spawn(executable, args, options);
                childProcess.on('error', (error: Error) => {
                    if (this.pauseValidation) {
                        resolve();
                        return;
                    }
                    this.showError(error, executable).catch(console.error);
                    this.pauseValidation = true;
                    resolve();
                });
                if (childProcess.pid) {
                    if (this.config!.trigger === 'onType') {
                        childProcess.stdin.write(textDocument.getText());
                        childProcess.stdin.end();
                    }
                    childProcess.stdout.on('data', (data: Buffer) => {
                        decoder.write(data).forEach(processLine);
                    });
                    childProcess.stdout.on('end', () => {
                        const line = decoder.end();
                        if (line) {
                            processLine(line);
                        }
                        this.diagnosticCollection!.set(textDocument.uri, diagnostics);
                        resolve();
                    });
                } else {
                    resolve();
                }
            } catch (error) {
                this.showError(error, executable).catch(console.error);
            }
        });
    }

    private async showError(error: unknown, executable: string): Promise<void> {
        let message: string;
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            if (this.config!.executable) {
                message = vscode.l10n.t(
                    "Cannot validate since {0} is not a valid php executable. Use the setting 'php.validate.executablePath' to configure the PHP executable.",
                    executable
                );
            } else {
                message = vscode.l10n.t(
                    "Cannot validate since no PHP executable is set. Use the setting 'php.validate.executablePath' to configure the PHP executable."
                );
            }
        } else {
            message =
                error instanceof Error && error.message
                    ? error.message
                    : vscode.l10n.t('Failed to run php using path: {0}. Reason is unknown.', executable);
        }
        if (!message) {
            return;
        }

        return this.showErrorMessage(message);
    }

    private async showErrorMessage(message: string): Promise<void> {
        const openSettings = vscode.l10n.t('Open Settings');
        const safeMessage = getSafeNotificationMessage(
            message,
            vscode.l10n.t(
                "PHP validation could not be started. Use the setting 'php.validate.executablePath' to configure the PHP executable."
            )
        );
        if (safeMessage !== message) {
            console.error(message);
        }
        if ((await vscode.window.showInformationMessage(safeMessage, openSettings)) === openSettings) {
            vscode.commands.executeCommand('workbench.action.openSettings', Setting.ExecutablePath);
        }
    }
}

interface IPhpConfig {
    readonly executable: string | undefined;
    readonly executableIsUserDefined: boolean | undefined;
    readonly trigger: RunTrigger;
}

async function getConfig(): Promise<IPhpConfig> {
    const section = vscode.workspace.getConfiguration();

    let executable: string | undefined;
    let executableIsUserDefined: boolean | undefined;
    const inspect = section.inspect<string>(Setting.ExecutablePath);
    if (inspect && inspect.workspaceValue) {
        executable = inspect.workspaceValue;
        executableIsUserDefined = false;
    } else if (inspect && inspect.globalValue) {
        executable = inspect.globalValue;
        executableIsUserDefined = true;
    } else {
        executable = undefined;
        executableIsUserDefined = undefined;
    }

    if (executable && !path.isAbsolute(executable)) {
        const first = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
        if (first) {
            executable = vscode.Uri.joinPath(first.uri, executable).fsPath;
        } else {
            executable = undefined;
        }
    } else if (!executable) {
        executable = await getPhpPath();
    }

    const trigger = section.get<string>(Setting.Run) === 'onType' ? 'onType' : 'onSave';
    return { executable, executableIsUserDefined, trigger };
}

async function getPhpPath(): Promise<string | undefined> {
    try {
        return await which('php');
    } catch {
        return undefined;
    }
}
