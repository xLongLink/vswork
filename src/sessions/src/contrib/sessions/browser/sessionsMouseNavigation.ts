/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { addDisposableListener, EventType } from '@vswork/core/browser/dom.js';
import { Event } from '@vswork/core/common/event.js';
import { Disposable, DisposableStore } from '@vswork/core/common/lifecycle.js';
import { IConfigurationService } from '@vswork/platform/configuration/common/configuration.js';
import { IWorkbenchContribution } from '@vswork/workbench/common/contributions.js';
import { ISessionsService } from '@vswork/workbench/contrib/sessions/browser/sessionsService.js';
import { IWindowCanvasService } from '@vswork/workbench/contrib/sessions/browser/windowCanvas.js';
import { MOUSE_BACK_FORWARD_NAVIGATION_SETTING } from '@vswork/workbench/services/history/common/history.js';
import { IWorkbenchLayoutService, Parts } from '@vswork/workbench/services/layout/browser/layoutService.js';

export class SessionsMouseNavigationContribution extends Disposable implements IWorkbenchContribution {
    static readonly ID = 'workbench.contrib.sessionsMouseNavigation';

    constructor(
        @IConfigurationService
        private readonly configurationService: IConfigurationService,
        @IWorkbenchLayoutService
        private readonly layoutService: IWorkbenchLayoutService,
        @ISessionsService private readonly sessionsService: ISessionsService,
        @IWindowCanvasService
        private readonly windowCanvasService: IWindowCanvasService
    ) {
        super();

        const mouseNavigationListeners = this._register(new DisposableStore());
        this._register(
            Event.runAndSubscribe(
                this.layoutService.onDidAddContainer,
                ({ container, disposables }) => {
                    const eventDisposables = disposables.add(new DisposableStore());
                    eventDisposables.add(
                        addDisposableListener(
                            container,
                            EventType.MOUSE_DOWN,
                            (event) => this.handleMouseNavigation(event, true),
                            true
                        )
                    );
                    eventDisposables.add(
                        addDisposableListener(
                            container,
                            EventType.MOUSE_UP,
                            (event) => this.handleMouseNavigation(event, false),
                            true
                        )
                    );
                    mouseNavigationListeners.add(eventDisposables);
                },
                { container: this.layoutService.mainContainer, disposables: this._store }
            )
        );
    }

    private handleMouseNavigation(event: MouseEvent, isMouseDown: boolean): void {
        if (
            !this.configurationService.getValue(MOUSE_BACK_FORWARD_NAVIGATION_SETTING) ||
            (this.layoutService.hasFocus(Parts.EDITOR_PART) && !this.windowCanvasService.activeCanvasId.get())
        ) {
            return;
        }

        if (event.button !== 3 && event.button !== 4) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        if (!isMouseDown) {
            return;
        }

        if (event.button === 3) {
            void this.sessionsService.openPreviousSession();
        } else {
            void this.sessionsService.openNextSession();
        }
    }
}
