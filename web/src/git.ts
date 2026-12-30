import type { Connection } from './connection';
import type { Resource } from './files';
import type { GitRequest } from './protocol';

export function workspaceGit(
    session: () => Pick<Connection, 'send'>,
    relative: (uri: Resource) => string,
    compactReads = false
) {
    return async (action: 'status' | 'stage' | 'unstage' | GitRequest['action'], uri?: Resource, value?: string) => {
        const path = uri ? relative(uri) : '';
        const reply = await session().send(
            action === 'status' || action === 'stage' || action === 'unstage'
                ? { op: action, path }
                : { op: 'git', action, path, value, outputOnly: compactReads || undefined }
        );
        if ('changes' in reply || ('output' in reply && !('processes' in reply))) return reply;
        throw new Error('Missing Git result.');
    };
}
