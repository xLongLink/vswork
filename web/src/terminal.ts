import type { Engine } from './files';
import type { Credentials, TerminalInput } from './protocol';

export function workspaceTerminal(
    engine: Engine,
    origin: string,
    credentials: Credentials,
    config: { executable?: string; args?: string | string[] } = {}
) {
    const write = new engine.Emitter<string>();
    const close = new engine.Emitter<number>();
    const decoder = new TextDecoder();
    let socket: WebSocket | undefined;
    let dimensions = { columns: 80, rows: 24 };
    function send(frame: TerminalInput) {
        if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(frame));
        }
    }
    return {
        onDidWrite: write.event,
        onDidClose: close.event,
        async open() {
            const args = typeof config.args === 'string' ? [config.args] : (config.args ?? []);
            const command = config.executable ? [config.executable, ...args] : undefined;
            if (
                command &&
                !(await engine.window.showInformationMessage(
                    `Run ${JSON.stringify(command)} in ${credentials.workspace}?`,
                    'Run'
                ))
            ) {
                close.fire(1);
                return;
            }
            const ws = new WebSocket(origin.replace(/^http/, 'ws') + '/v1/terminal');
            socket = ws;
            ws.binaryType = 'arraybuffer';
            ws.onopen = () => {
                ws.send(JSON.stringify({ ...credentials, command }));
                send(dimensions);
            };
            ws.onmessage = (event: MessageEvent<ArrayBuffer>) =>
                write.fire(decoder.decode(event.data, { stream: true }));
            ws.onclose = (event) => {
                if (event.code !== 1000) {
                    write.fire(`\r\nTerminal connection closed (${event.code}). ${event.reason}\r\n`);
                }
                close.fire(event.code === 1000 && /^\d+$/.test(event.reason) ? Number(event.reason) : 1);
            };
        },
        handleInput(input: string) {
            send({ input });
        },
        setDimensions(columns: number, rows: number) {
            if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns <= 0 || rows <= 0) {
                return;
            }
            dimensions = { columns, rows };
            send(dimensions);
        },
        close() {
            socket?.close();
        }
    };
}
