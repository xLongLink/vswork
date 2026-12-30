import { expect, test } from 'bun:test';
import { InMemoryStorageService } from '@vswork/platform/storage/common/storage.js';
import { Chats, title } from '../../../../src/vs/workbench/contrib/chats/browser/chats.js';

test('sending moves a chat to the top and restores its history and other drafts', async () => {
    const storage = new InMemoryStorageService();
    const chats = new Chats(storage);
    const first = chats.create();
    const second = chats.create();
    chats.edit(first, '  Review editor changes\nCheck spacing  ');
    chats.send(first);
    expect(title(first)).toBe('Review editor changes');
    chats.rename(first, 'Editor');
    chats.edit(second, 'Unsent');
    await storage.flush();
    chats.dispose();

    const restored = new Chats(storage);
    const [active, pending] = restored.items;
    expect(title(active)).toBe('Editor');
    expect(active.messages).toEqual(['Review editor changes\nCheck spacing']);
    expect(active.draft).toBe('');
    expect(pending.draft).toBe('Unsent');
    restored.remove(active);
    restored.dispose();
    const reopened = new Chats(storage);
    expect(reopened.items.map(chat => chat.id)).toEqual([second.id]);
    reopened.dispose();
    storage.dispose();
});
