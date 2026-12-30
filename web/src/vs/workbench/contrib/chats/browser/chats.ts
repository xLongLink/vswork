import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { localize } from '@vswork/core/nls.js';
import { InstantiationType, registerSingleton } from '@vswork/platform/instantiation/common/extensions.js';
import { createDecorator } from '@vswork/platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '@vswork/platform/storage/common/storage.js';

export interface Chat {
    id: string;
    title: string;
    messages: string[];
    draft: string;
}

function isChat(value: unknown): value is Chat {
    return !!value && typeof value === 'object' &&
        'id' in value && typeof value.id === 'string' &&
        'title' in value && typeof value.title === 'string' &&
        'draft' in value && typeof value.draft === 'string' &&
        'messages' in value && Array.isArray(value.messages) && value.messages.every(m => typeof m === 'string');
}

export function title(chat: Chat): string {
    return chat.title || chat.messages[0]?.split('\n')[0].slice(0, 80) || localize('newChat', 'New Chat');
}

const key = 'vswork.chats';
export const IChats = createDecorator<Chats>(key);

export class Chats extends Disposable {
    declare readonly _serviceBrand: undefined;
    private readonly changed = this._register(new Emitter<Chat>());
    readonly onDidChange = this.changed.event;
    private readonly draftChanged = this._register(new Emitter<Chat>());
    readonly onDidChangeDraft = this.draftChanged.event;
    readonly items: Chat[];

    constructor(@IStorageService private readonly storage: IStorageService) {
        super();
        const saved: unknown = storage.getObject(key, StorageScope.WORKSPACE);
        this.items = Array.isArray(saved) ? saved.filter(isChat) : [];
        this._register(storage.onWillSaveState(() => this.save()));
    }

    create(): Chat {
        const chat = { id: generateUuid(), title: '', messages: [], draft: '' };
        this.items.unshift(chat);
        this.save(chat);
        return chat;
    }

    edit(chat: Chat, draft: string): void {
        chat.draft = draft;
        this.draftChanged.fire(chat);
    }

    send(chat: Chat): void {
        const text = chat.draft.trim();
        const index = this.items.indexOf(chat);
        if (!text || index < 0) return;
        chat.messages.push(text);
        chat.draft = '';
        this.items.splice(index, 1);
        this.items.unshift(chat);
        this.save(chat);
    }

    rename(chat: Chat, name: string): void {
        chat.title = name.trim();
        this.save(chat);
    }

    remove(chat: Chat): void {
        const index = this.items.indexOf(chat);
        if (index < 0) return;
        this.items.splice(index, 1);
        this.save(chat);
    }

    private save(chat?: Chat): void {
        this.storage.store(key, this.items, StorageScope.WORKSPACE, StorageTarget.MACHINE);
        if (chat) this.changed.fire(chat);
    }
}

registerSingleton(IChats, Chats, InstantiationType.Delayed);
