import { Emitter } from '@vswork/core/common/event.js';
import { Disposable } from '@vswork/core/common/lifecycle.js';
import { isMacintosh } from '@vswork/core/common/platform.js';
import type { BrowserWindow, WebContentsView } from 'electron';

import type { ICodeWindow } from '../../window/electron-main/window.js';

/** The original workbench remains the BrowserWindow's content. Other projects
 * cover it one at a time, retaining their own renderer and preload configuration. */
export class ProjectViews extends Disposable {
    private readonly views = new Map<ICodeWindow, WebContentsView>();
    private readonly changed = this._register(new Emitter<{ previous: number; current: number }>());
    readonly onDidChange = this.changed.event;
    active: ICodeWindow;

    constructor(
        private readonly owner: ICodeWindow,
        private readonly host: BrowserWindow
    ) {
        super();
        this.active = owner;
        host.on('resize', this.layout);
        host.on('focus', this.focusActive);
        owner.webContents.on('focus', this.focusActive);
    }

    get windows(): ICodeWindow[] {
        return [this.owner, ...this.views.keys()];
    }

    add(window: ICodeWindow, view: WebContentsView): void {
        this.views.set(window, view);
        view.setVisible(false);
        this.host.contentView.addChildView(view);
        this.resize(view);
    }

    private readonly layout = () => {
        const view = this.views.get(this.active);
        if (view) {
            this.resize(view);
        }
    };

    private readonly focusActive = () => {
        if (this.active !== this.owner && !this.active.webContents.isDestroyed()) {
            this.active.webContents.focus();
        }
    };

    private resize(view: WebContentsView): void {
        const [width, height] = this.host.getContentSize();
        view.setBounds({ x: 0, y: 0, width, height });
    }

    select(window: ICodeWindow): void {
        if (this.active === window) {
            return;
        }
        const previous = this.active;
        if (isMacintosh) {
            this.host.setRepresentedFilename(window.getRepresentedFilename() ?? '');
            this.host.setDocumentEdited(window.isDocumentEdited());
        }
        this.views.get(previous)?.setVisible(false);
        this.active = window;
        this.layout();
        this.views.get(window)?.setVisible(true);
        this.host.setTitle(window.webContents.getTitle());
        this.changed.fire({ previous: previous.id, current: window.id });
    }

    remove(window: ICodeWindow): void {
        const view = this.views.get(window);
        if (!view) {
            return;
        }
        this.views.delete(window);
        if (!this.host.isDestroyed()) {
            if (this.active === window) {
                this.owner.focus();
            }
            this.host.contentView.removeChildView(view);
        }
        if (!window.webContents.isDestroyed()) {
            window.webContents.close();
        }
    }

    override dispose(): void {
        this.host.off('resize', this.layout);
        this.host.off('focus', this.focusActive);
        this.owner.webContents.off('focus', this.focusActive);
        for (const window of this.views.keys()) {
            this.remove(window);
        }
        super.dispose();
    }
}
