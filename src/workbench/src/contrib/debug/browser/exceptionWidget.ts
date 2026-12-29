/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/exceptionWidget.css';
import * as dom from '@vswork/core/browser/dom.js';
import { ActionBar } from '@vswork/core/browser/ui/actionbar/actionbar.js';
import { Action } from '@vswork/core/common/actions.js';
import { RunOnceScheduler } from '@vswork/core/common/async.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { Color } from '@vswork/core/common/color.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import * as nls from '@vswork/core/nls.js';
import { ICodeEditor } from '@vswork/editor/browser/editorBrowser.js';
import { EditorOption } from '@vswork/editor/common/config/editorOptions.js';
import { Range } from '@vswork/editor/common/core/range.js';
import { ZoneWidget } from '@vswork/editor/contrib/zoneWidget/browser/zoneWidget.js';
import { IClipboardService } from '@vswork/platform/clipboard/common/clipboardService.js';
import { IInstantiationService } from '@vswork/platform/instantiation/common/instantiation.js';
import { registerColor } from '@vswork/platform/theme/common/colorRegistry.js';
import { widgetClose } from '@vswork/platform/theme/common/iconRegistry.js';
import { IColorTheme, IThemeService } from '@vswork/platform/theme/common/themeService.js';

import { EDITOR_CONTRIBUTION_ID, IDebugEditorContribution, IDebugSession, IExceptionInfo } from '../common/debug.js';
import { DebugLinkHoverBehavior, DebugLinkHoverBehaviorTypeData, LinkDetector } from './linkDetector.js';

const $ = dom.$;

// theming

const debugExceptionWidgetBorder = registerColor(
    'debugExceptionWidget.border',
    '#a31515',
    nls.localize('debugExceptionWidgetBorder', 'Exception widget border color.')
);
const debugExceptionWidgetBackground = registerColor(
    'debugExceptionWidget.background',
    { dark: '#420b0d', light: '#f1dfde', hcDark: '#420b0d', hcLight: '#f1dfde' },
    nls.localize('debugExceptionWidgetBackground', 'Exception widget background color.')
);

export class ExceptionWidget extends ZoneWidget {
    private backgroundColor: Color | undefined;

    constructor(
        editor: ICodeEditor,
        private exceptionInfo: IExceptionInfo,
        private debugSession: IDebugSession | undefined,
        private readonly shouldScroll: () => boolean,
        @IThemeService themeService: IThemeService,
        @IInstantiationService
        private readonly instantiationService: IInstantiationService,
        @IClipboardService private readonly clipboardService: IClipboardService
    ) {
        super(editor, {
            showFrame: true,
            showArrow: true,
            isAccessible: true,
            frameWidth: 1,
            className: 'exception-widget-container'
        });

        this.applyTheme(themeService.getColorTheme());
        this._disposables.add(themeService.onDidColorThemeChange(this.applyTheme.bind(this)));

        this.create();
        const onDidLayoutChangeScheduler = new RunOnceScheduler(() => this._doLayout(undefined, undefined), 50);
        this._disposables.add(this.editor.onDidLayoutChange(() => onDidLayoutChangeScheduler.schedule()));
        this._disposables.add(onDidLayoutChangeScheduler);
    }

    private applyTheme(theme: IColorTheme): void {
        this.backgroundColor = theme.getColor(debugExceptionWidgetBackground);
        const frameColor = theme.getColor(debugExceptionWidgetBorder);
        this.style({ arrowColor: frameColor, frameColor: frameColor }); // style() will trigger _applyStyles
    }

    protected override _applyStyles(): void {
        if (this.container) {
            this.container.style.backgroundColor = this.backgroundColor ? this.backgroundColor.toString() : '';
        }
        super._applyStyles();
    }

    protected _fillContainer(container: HTMLElement): void {
        this.setCssClass('exception-widget');
        // Set the font size and line height to the one from the editor configuration.
        const fontInfo = this.editor.getOption(EditorOption.fontInfo);
        container.style.fontSize = `${fontInfo.fontSize}px`;
        container.style.lineHeight = `${fontInfo.lineHeight}px`;
        container.tabIndex = 0;
        const title = $('.title');
        const label = $('.label');
        dom.append(title, label);
        const actions = $('.actions');
        dom.append(title, actions);
        label.textContent = this.exceptionInfo.id
            ? nls.localize('exceptionThrownWithId', 'Exception has occurred: {0}', this.exceptionInfo.id)
            : nls.localize('exceptionThrown', 'Exception has occurred.');
        let ariaLabel = label.textContent;

        const actionBar = this._disposables.add(new ActionBar(actions));
        actionBar.push(
            new Action(
                'editor.copyExceptionInfo',
                nls.localize('copy', 'Copy'),
                ThemeIcon.asClassName(Codicon.copy),
                true,
                async () => {
                    const clipboardText = this.buildExceptionText();
                    await this.clipboardService.writeText(clipboardText);
                }
            ),
            { label: false, icon: true }
        );
        actionBar.push(
            new Action(
                'editor.closeExceptionWidget',
                nls.localize('close', 'Close'),
                ThemeIcon.asClassName(widgetClose),
                true,
                () => {
                    const contribution = this.editor.getContribution<IDebugEditorContribution>(EDITOR_CONTRIBUTION_ID);
                    contribution?.closeExceptionWidget();
                }
            ),
            { label: false, icon: true }
        );

        dom.append(container, title);

        if (this.exceptionInfo.description) {
            const description = $('.description');
            description.textContent = this.exceptionInfo.description;
            ariaLabel += ', ' + this.exceptionInfo.description;
            dom.append(container, description);
        }

        if (this.exceptionInfo.details && this.exceptionInfo.details.stackTrace) {
            const stackTrace = $('.stack-trace');
            const linkDetector = this.instantiationService.createInstance(LinkDetector);
            const hoverBehaviour: DebugLinkHoverBehaviorTypeData = {
                store: this._disposables,
                type: DebugLinkHoverBehavior.Rich
            };
            const linkedStackTrace = linkDetector.linkify(
                this.exceptionInfo.details.stackTrace,
                hoverBehaviour,
                true,
                this.debugSession ? this.debugSession.root : undefined,
                undefined
            );
            stackTrace.appendChild(linkedStackTrace);
            dom.append(container, stackTrace);
            ariaLabel += ', ' + this.exceptionInfo.details.stackTrace;
        }
        container.setAttribute('aria-label', ariaLabel);
    }

    protected override _doLayout(_heightInPixel: number | undefined, _widthInPixel: number | undefined): void {
        // Reload the height with respect to the exception text content and relayout it to match the line count.
        this.container!.style.height = 'initial';

        const lineHeight = this.editor.getOption(EditorOption.lineHeight);
        const arrowHeight = Math.round(lineHeight / 3);
        const computedLinesNumber = Math.ceil((this.container!.offsetHeight + arrowHeight) / lineHeight);

        this._relayout(computedLinesNumber);
    }

    protected override revealRange(range: Range, isLastLine: boolean): void {
        // Only reveal/scroll if this widget should scroll
        // For inactive editors, skip the reveal to prevent scrolling
        if (this.shouldScroll()) {
            super.revealRange(range, isLastLine);
        }
    }

    private buildExceptionText(): string {
        const parts: string[] = [];
        if (this.exceptionInfo.id) {
            parts.push(nls.localize('exceptionThrownWithId', 'Exception has occurred: {0}', this.exceptionInfo.id));
        } else {
            parts.push(nls.localize('exceptionThrown', 'Exception has occurred.'));
        }
        if (this.exceptionInfo.description) {
            parts.push(this.exceptionInfo.description);
        }
        if (this.exceptionInfo.details?.stackTrace) {
            parts.push(this.exceptionInfo.details.stackTrace);
        }
        return parts.join('\n');
    }

    focus(): void {
        // Focus into the container for accessibility purposes so the exception and stack trace gets read
        this.container?.focus();
    }

    override hasFocus(): boolean {
        if (!this.container) {
            return false;
        }

        return dom.isAncestorOfActiveElement(this.container);
    }

    getWhitespaceHeight(): number {
        // Returns the height of the whitespace zone from the editor's whitespaces
        // This is more accurate than the container height as it includes the actual zone dimensions
        if (!this._viewZone || !this._viewZone.id) {
            return 0;
        }

        const whitespaces = this.editor.getWhitespaces();
        const whitespace = whitespaces.find((ws) => ws.id === this._viewZone!.id);
        return whitespace ? whitespace.height : 0;
    }
}
