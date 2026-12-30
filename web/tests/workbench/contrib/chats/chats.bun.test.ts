import { expect, test } from 'bun:test';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';
import { Chats, title } from '../../../../src/vs/workbench/contrib/chats/browser/chats.js';
import type { WorkspaceChat } from '../../../../src/protocol';

test('remote history restores into open tabs, while drafts stay local across failed and pending sends', async () => {
    const storage = new InMemoryStorageService();
    const response = Promise.withResolvers<WorkspaceChat[]>();
    const record = { id: crypto.randomUUID(), title: '', revision: 1, messages: ['Shared message'] };
    const chats = new Chats(storage, {
        _serviceBrand: undefined,
        options: { workspaceChats: { agent: true, async request(change) {
            if (!change) return [record];
            if (change.action === 'agent') return response.promise;
            throw new Error('Disconnected');
        } } }
    });
    await chats.ready;
    const chat = chats.items[0];
    chats.edit(chat, 'Try again');
    await chats.send(chat);
    expect(chat.error).toBe('Disconnected');
    expect(chat.draft).toBe('Try again');
    const pending = chats.send(chat, true);
    chats.edit(chat, 'My next thought');
    const updated = { ...record, revision: 3, messages: ['Shared message', 'Try again', { answer: 'Done' }] };
    response.resolve([updated]);
    await pending;
    expect(chat.messages.at(-1)).toEqual({ answer: 'Done' });
    expect(chat.draft).toBe('My next thought');
    chats.dispose();
    const restored = new Chats(storage, {
        _serviceBrand: undefined,
        options: { workspaceChats: { agent: true, request: async () => [updated] } }
    });
    const tab = restored.items[0];
    expect(tab.messages).toEqual([]);
    await restored.ready;
    expect(tab.messages).toEqual(updated.messages);
    expect(tab.draft).toBe('My next thought');
    restored.dispose();
    storage.dispose();
});

test('sending moves a chat to the top and restores its history and other drafts', async () => {
    const storage = new InMemoryStorageService();
    const chats = new Chats(storage, { _serviceBrand: undefined });
    const first = chats.create();
    const second = chats.create();
    chats.edit(first, '  Review editor changes\nCheck spacing  ');
    chats.send(first);
    expect(title(first)).toBe('Review editor changes');
    chats.rename(first, 'Editor');
    chats.edit(second, 'Unsent');
    await storage.flush();
    chats.dispose();

    const restored = new Chats(storage, { _serviceBrand: undefined });
    const [active, pending] = restored.items;
    expect(title(active)).toBe('Editor');
    expect(active.messages).toEqual(['Review editor changes\nCheck spacing']);
    expect(active.draft).toBe('');
    expect(pending.draft).toBe('Unsent');
    restored.remove(active);
    restored.dispose();
    const reopened = new Chats(storage, { _serviceBrand: undefined });
    expect(reopened.items.map(chat => chat.id)).toEqual([second.id]);
    reopened.dispose();
    storage.dispose();
});
