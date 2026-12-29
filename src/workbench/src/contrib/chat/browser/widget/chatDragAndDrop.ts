/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DataTransfers } from '@vswork/core/browser/dnd.js';
import { $, DragAndDropObserver, getWindow, isHTMLElement } from '@vswork/core/browser/dom.js';
import { renderFormattedText } from '@vswork/core/browser/formattedTextRenderer.js';
import { renderLabelWithIcons } from '@vswork/core/browser/ui/iconLabel/iconLabels.js';
import { coalesce } from '@vswork/core/common/arrays.js';
import { CancellationToken } from '@vswork/core/common/cancellation.js';
import { Codicon } from '@vswork/core/common/codicons.js';
import { UriList } from '@vswork/core/common/dataTransfer.js';
import { onUnexpectedError } from '@vswork/core/common/errors.js';
import { DisposableStore, IDisposable, toDisposable } from '@vswork/core/common/lifecycle.js';
import { Mimes } from '@vswork/core/common/mime.js';
import { URI } from '@vswork/core/common/uri.js';
import { localize } from '@vswork/core/nls.js';
import {
    CodeDataTransfers,
    containsDragType,
    extractEditorsDropData,
    extractMarkerDropData,
    extractNotebookCellOutputDropData,
    extractSymbolDropData
} from '@vswork/platform/dnd/browser/dnd.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import { IThemeService, Themable } from '@vswork/platform/theme/common/themeService.js';
import { ISharedWebContentExtractorService } from '@vswork/platform/webContentExtractor/common/webContentExtractor.js';

import { isPassThroughDrag, isPassThroughModifierHeld, registerInputDropTarget } from '../../../../browser/dnd.js';
import { IExtensionService, isProposedApiEnabled } from '../../../../services/extensions/common/extensions.js';
import { extractSCMHistoryItemDropData } from '../../../scm/browser/scmHistoryChatContext.js';
import { IChatRequestVariableEntry } from '../../common/attachments/chatVariableEntries.js';
import { IChatAttachmentResolveService, ImageTransferData } from '../attachments/chatAttachmentResolveService.js';
import { IChatAttachmentTarget, IChatWidget } from '../chat.js';
import { convertStringToUInt8Array } from '../chatImageUtils.js';
import { IChatInputStyles } from './input/chatInputPart.js';

enum ChatDragAndDropType {
    FILE_INTERNAL,
    FILE_EXTERNAL,
    FOLDER,
    IMAGE,
    SYMBOL,
    HTML,
    MARKER,
    NOTEBOOK_CELL_OUTPUT,
    SCM_HISTORY_ITEM
}

const IMAGE_DATA_REGEX = /^data:image\/[a-z]+;base64,/;
const URL_REGEX = /^https?:\/\/.+/;

export class ChatDragAndDrop extends Themable {
    private readonly overlays: Map<
        HTMLElement,
        { overlay: HTMLElement; disposable: IDisposable; observer: DragAndDropObserver }
    > = new Map();
    /** The hints that placement overlays showed over the inputs of targets that took the drag from them (see {@link IInputDropTarget.adoptHint}). */
    private readonly adoptedHints = new Map<HTMLElement, string>();
    private overlayText?: HTMLElement;
    private disableOverlay: boolean = false;

    constructor(
        private readonly widgetRef: () => IChatWidget | undefined,
        private readonly attachmentTarget: IChatAttachmentTarget,
        private readonly styles: IChatInputStyles,
        @IThemeService themeService: IThemeService,
        @IExtensionService private readonly extensionService: IExtensionService,
        @ISharedWebContentExtractorService
        private readonly webContentExtractorService: ISharedWebContentExtractorService,
        @ILogService private readonly logService: ILogService,
        @IChatAttachmentResolveService
        private readonly chatAttachmentResolveService: IChatAttachmentResolveService
    ) {
        super(themeService);

        this.updateStyles();

        this._register(
            toDisposable(() => {
                this.overlays.forEach(({ overlay, disposable }) => {
                    disposable.dispose();
                    overlay.remove();
                });

                this.overlays.clear();
                this.adoptedHints.clear();
                this.currentActiveTarget = undefined;
                this.overlayText?.remove();
                this.overlayText = undefined;
            })
        );
    }

    addOverlay(target: HTMLElement, overlayContainer: HTMLElement, inputTarget: HTMLElement = target): void {
        this.removeOverlay(target);

        this.overlays.set(target, this.createOverlay(target, overlayContainer, inputTarget));
    }

    removeOverlay(target: HTMLElement): void {
        if (this.currentActiveTarget === target) {
            this.currentActiveTarget = undefined;
        }

        const existingOverlay = this.overlays.get(target);
        if (existingOverlay) {
            existingOverlay.overlay.remove();
            existingOverlay.disposable.dispose();
            this.overlays.delete(target);
        }
        this.adoptedHints.delete(target);
    }

    setDisabledOverlay(disable: boolean) {
        this.disableOverlay = disable;
    }

    /** Clears feedback and enter/leave tracking after an internally handled drag. */
    resetDragState(): void {
        if (this.currentActiveTarget) {
            this.setOverlay(this.currentActiveTarget, undefined);
            this.currentActiveTarget = undefined;
        }
        for (const { observer } of this.overlays.values()) {
            observer.reset();
        }
    }

    private currentActiveTarget: HTMLElement | undefined = undefined;
    private createOverlay(
        target: HTMLElement,
        overlayContainer: HTMLElement,
        inputTarget: HTMLElement
    ): { overlay: HTMLElement; disposable: IDisposable; observer: DragAndDropObserver } {
        const overlay = document.createElement('div');
        overlay.classList.add('chat-dnd-overlay');
        this.updateOverlayStyles(overlay);
        overlayContainer.appendChild(overlay);

        const disposable = new DisposableStore();
        const getHint = (passThroughModifier: string | undefined) =>
            passThroughModifier
                ? localize(
                      {
                          key: 'chatInputDropHintWithModifier',
                          comment: [
                              '{0} is a key, such as Shift. Keep the underscores around it: they show it as a key.'
                          ]
                      },
                      'Drag here or hold __{0}__ to attach to chat',
                      passThroughModifier
                  )
                : localize('chatInputDropHint', 'Drag here to attach to chat');
        // Whether the drag is let through to the input: by a pane around the target, such as the editor area of a chat editor
        // while the key to drop into the editor is held, or by that key held over the target itself, which lets drags through to
        // the input of every chat, wherever it shows. The input takes the drag then, as with the drag over it, until the drag
        // leaves: also once the key is released, and the panes around it leave the drag to it until then (`letsThrough`).
        let letThrough = false;
        // The pane around the input, such as a grid that opens what is dropped on it, leaves the input the drags it takes.
        disposable.add(
            registerInputDropTarget(inputTarget, {
                accepts: (e) => !this.disableOverlay && this.isDragEventSupported(e),
                area: target,
                getHint,
                adoptHint: (hint) => this.adoptedHints.set(target, hint),
                letsThrough: () => letThrough && this.currentActiveTarget === target
            })
        );
        // Whether the overlay fits the input, rather than covering the whole target.
        let fitsInput = false;
        const observer = disposable.add(
            new DragAndDropObserver(target, {
                onDragOver: (e) => {
                    if (this.disableOverlay || containsDragType(e, CodeDataTransfers.CHAT_REFERENCE)) {
                        return;
                    }

                    const entering = target !== this.currentActiveTarget;
                    letThrough =
                        (letThrough && !entering) ||
                        isPassThroughDrag(target, e) ||
                        (inputTarget !== target && isPassThroughModifierHeld(e));
                    const fittedInput = fitsInput && !entering;
                    fitsInput = this.layoutOverlay(overlay, overlayContainer, target, inputTarget, e, letThrough);

                    // Nor does the target take drags while the input does not show, such as while an empty state replaces it.
                    if (!fitsInput && inputTarget !== target && !isShown(inputTarget)) {
                        if (e.dataTransfer) {
                            e.dataTransfer.dropEffect = 'none';
                        }
                        if (!entering) {
                            this.setOverlay(target, undefined);
                            this.currentActiveTarget = undefined;
                        }
                        return;
                    }

                    if (!fitsInput) {
                        // Over the whole target, the overlay says what it says there
                        this.adoptedHints.delete(target);
                    }

                    e.stopPropagation();
                    e.preventDefault();

                    // The overlay that fits the input is under a drag off the input, such as after the input moved: what is under
                    // the overlay takes the drag. Covering the whole target instead would hide the drag from a pane around it that
                    // takes it there, such as a grid that opens what is dropped on it, as long as the drag stays over the overlay.
                    if (fittedInput && !fitsInput && isHTMLElement(e.target) && overlay.contains(e.target)) {
                        this.setOverlay(target, undefined);
                        this.currentActiveTarget = undefined;
                        return;
                    }

                    if (!entering) {
                        return;
                    }

                    if (this.currentActiveTarget) {
                        this.setOverlay(this.currentActiveTarget, undefined);
                    }

                    this.currentActiveTarget = target;

                    this.onDragEnter(e, target);
                },
                onDragLeave: (e) => {
                    if (this.disableOverlay || containsDragType(e, CodeDataTransfers.CHAT_REFERENCE)) {
                        return;
                    }
                    if (target === this.currentActiveTarget) {
                        this.currentActiveTarget = undefined;
                    }

                    this.onDragLeave(e, target);
                },
                onDrop: (e) => {
                    if (this.disableOverlay || containsDragType(e, CodeDataTransfers.CHAT_REFERENCE)) {
                        return;
                    }
                    e.stopPropagation();
                    e.preventDefault();

                    if (target !== this.currentActiveTarget) {
                        return;
                    }

                    this.currentActiveTarget = undefined;
                    this.onDrop(e, target);
                }
            })
        );

        return { overlay, disposable, observer };
    }

    private layoutOverlay(
        overlay: HTMLElement,
        overlayContainer: HTMLElement,
        target: HTMLElement,
        inputTarget: HTMLElement,
        e: DragEvent,
        letThrough: boolean
    ): boolean {
        if (inputTarget === target) {
            return false;
        }

        const input = inputTarget.getBoundingClientRect();
        const shown = input.width > 0 && input.height > 0;
        const overInput =
            e.clientX >= input.left && e.clientX <= input.right && e.clientY >= input.top && e.clientY <= input.bottom;
        const fitsInput = shown && (overInput || letThrough);
        if (!fitsInput) {
            overlay.classList.remove('input-drop-target-outline');
            overlay.style.top =
                overlay.style.left =
                overlay.style.width =
                overlay.style.height =
                overlay.style.borderRadius =
                    '';
            return false;
        }

        // Measures before it writes, as this runs on every `dragover`
        const container = overlayContainer.getBoundingClientRect();
        const top = input.top - container.top - overlayContainer.clientTop;
        const left = input.left - container.left - overlayContainer.clientLeft;
        // Shaped as the input is, whose corners depend on where it shows and on what is docked on it.
        const borderRadius = getWindow(inputTarget).getComputedStyle(inputTarget).borderRadius;
        overlay.classList.add('input-drop-target-outline');
        overlay.style.top = `${top}px`;
        overlay.style.left = `${left}px`;
        overlay.style.width = `${input.width}px`;
        overlay.style.height = `${input.height}px`;
        overlay.style.borderRadius = borderRadius;
        return fitsInput;
    }

    private onDragEnter(e: DragEvent, target: HTMLElement): void {
        const estimatedDropType = this.guessDropType(e);
        this.updateDropFeedback(e, target, estimatedDropType);
    }

    private onDragLeave(e: DragEvent, target: HTMLElement): void {
        this.updateDropFeedback(e, target, undefined);
    }

    private onDrop(e: DragEvent, target: HTMLElement): void {
        this.updateDropFeedback(e, target, undefined);
        this.drop(e)?.catch(onUnexpectedError);
    }

    private async drop(e: DragEvent): Promise<void> {
        // Resolving the dropped attachments takes time, so the drop point is mapped while the input is as it was dropped on.
        const dropPosition = this.attachmentTarget.getDropPosition?.(e.clientX, e.clientY);
        const contexts = await this.resolveAttachmentsFromDragEvent(e);
        if (contexts.length === 0) {
            return;
        }

        this.attachmentTarget.addAttachments(contexts, dropPosition);
    }

    private updateDropFeedback(e: DragEvent, target: HTMLElement, dropType: ChatDragAndDropType | undefined): void {
        const showOverlay = dropType !== undefined;
        if (e.dataTransfer) {
            e.dataTransfer.dropEffect = showOverlay ? 'copy' : 'none';
        }

        this.setOverlay(target, dropType);
    }

    private guessDropType(e: DragEvent): ChatDragAndDropType | undefined {
        // This is an estimation based on the datatransfer types/items
        if (containsDragType(e, CodeDataTransfers.CHAT_REFERENCE)) {
            return undefined;
        }
        if (containsDragType(e, CodeDataTransfers.NOTEBOOK_CELL_OUTPUT)) {
            return ChatDragAndDropType.NOTEBOOK_CELL_OUTPUT;
        } else if (containsDragType(e, CodeDataTransfers.SCM_HISTORY_ITEM)) {
            return ChatDragAndDropType.SCM_HISTORY_ITEM;
        } else if (containsImageDragType(e)) {
            return this.extensionService.extensions.some((ext) => isProposedApiEnabled(ext, 'chatReferenceBinaryData'))
                ? ChatDragAndDropType.IMAGE
                : undefined;
        } else if (containsDragType(e, 'text/html')) {
            return ChatDragAndDropType.HTML;
        } else if (containsDragType(e, CodeDataTransfers.SYMBOLS)) {
            return ChatDragAndDropType.SYMBOL;
        } else if (containsDragType(e, CodeDataTransfers.MARKERS)) {
            return ChatDragAndDropType.MARKER;
        } else if (containsDragType(e, DataTransfers.FILES)) {
            return ChatDragAndDropType.FILE_EXTERNAL;
        } else if (containsDragType(e, CodeDataTransfers.EDITORS)) {
            return ChatDragAndDropType.FILE_INTERNAL;
        } else if (
            containsDragType(
                e,
                Mimes.uriList,
                CodeDataTransfers.FILES,
                DataTransfers.RESOURCES,
                DataTransfers.INTERNAL_URI_LIST
            )
        ) {
            return ChatDragAndDropType.FOLDER;
        }

        return undefined;
    }

    private isDragEventSupported(e: DragEvent): boolean {
        // if guessed drop type is undefined, it means the drop is not supported
        const dropType = this.guessDropType(e);
        return dropType !== undefined;
    }

    private getDropTypeName(type: ChatDragAndDropType): string {
        switch (type) {
            case ChatDragAndDropType.FILE_INTERNAL:
                return localize('file', 'File');
            case ChatDragAndDropType.FILE_EXTERNAL:
                return localize('file', 'File');
            case ChatDragAndDropType.FOLDER:
                return localize('folder', 'Folder');
            case ChatDragAndDropType.IMAGE:
                return localize('image', 'Image');
            case ChatDragAndDropType.SYMBOL:
                return localize('symbol', 'Symbol');
            case ChatDragAndDropType.MARKER:
                return localize('problem', 'Problem');
            case ChatDragAndDropType.HTML:
                return localize('url', 'URL');
            case ChatDragAndDropType.NOTEBOOK_CELL_OUTPUT:
                return localize('notebookOutput', 'Output');
            case ChatDragAndDropType.SCM_HISTORY_ITEM:
                return localize('scmHistoryItem', 'Change');
        }
    }

    private async resolveAttachmentsFromDragEvent(e: DragEvent): Promise<IChatRequestVariableEntry[]> {
        if (!this.isDragEventSupported(e)) {
            return [];
        }

        if (containsDragType(e, CodeDataTransfers.NOTEBOOK_CELL_OUTPUT)) {
            const notebookOutputData = extractNotebookCellOutputDropData(e);
            if (notebookOutputData) {
                return this.chatAttachmentResolveService.resolveNotebookOutputAttachContext(notebookOutputData);
            }
        }

        if (containsDragType(e, CodeDataTransfers.SCM_HISTORY_ITEM)) {
            const scmHistoryItemData = extractSCMHistoryItemDropData(e);
            if (scmHistoryItemData) {
                return this.chatAttachmentResolveService.resolveSourceControlHistoryItemAttachContext(
                    scmHistoryItemData
                );
            }
        }

        const markerData = extractMarkerDropData(e);
        if (markerData) {
            return this.chatAttachmentResolveService.resolveMarkerAttachContext(markerData);
        }

        if (containsDragType(e, CodeDataTransfers.SYMBOLS)) {
            const symbolsData = extractSymbolDropData(e);
            return this.chatAttachmentResolveService.resolveSymbolsAttachContext(symbolsData);
        }

        const editorDragData = extractEditorsDropData(e);
        if (editorDragData.length > 0) {
            return coalesce(
                await Promise.all(
                    editorDragData.map((editorInput) => {
                        return this.chatAttachmentResolveService.resolveEditorAttachContext(editorInput);
                    })
                )
            );
        }

        const internal = e.dataTransfer?.getData(DataTransfers.INTERNAL_URI_LIST);
        if (internal) {
            const uriList = UriList.parse(internal);
            if (uriList.length) {
                return coalesce(
                    await Promise.all(
                        uriList.map((uri) =>
                            this.chatAttachmentResolveService.resolveEditorAttachContext({ resource: URI.parse(uri) })
                        )
                    )
                );
            }
        }

        if (
            !containsDragType(e, DataTransfers.INTERNAL_URI_LIST) &&
            containsDragType(e, Mimes.uriList) &&
            (containsDragType(e, Mimes.html) ||
                containsDragType(e, Mimes.text)) /* Text mime needed for safari support */
        ) {
            return this.resolveHTMLAttachContext(e);
        }

        return [];
    }

    private async downloadImageAsUint8Array(url: string): Promise<Uint8Array | undefined> {
        try {
            const extractedImages = await this.webContentExtractorService.readImage(
                URI.parse(url),
                CancellationToken.None
            );
            if (extractedImages) {
                return extractedImages.buffer;
            }
        } catch (error) {
            this.logService.warn('Fetch failed:', error);
        }

        // TODO: use dnd provider to insert text @justschen
        const widget = this.widgetRef();
        const selection = widget?.inputEditor.getSelection();
        if (selection && widget) {
            widget.inputEditor.executeEdits('chatInsertUrl', [{ range: selection, text: url }]);
        }

        this.logService.warn(
            `Image URLs must end in .jpg, .png, .gif, .webp, or .bmp. Failed to fetch image from this URL: ${url}`
        );
        return undefined;
    }

    private async resolveHTMLAttachContext(e: DragEvent): Promise<IChatRequestVariableEntry[]> {
        const existingAttachmentNames = new Set<string>(
            this.attachmentTarget.attachments.map((attachment) => attachment.name)
        );
        const createDisplayName = (): string => {
            const baseName = localize('dragAndDroppedImageName', 'Image from URL');
            let uniqueName = baseName;
            let baseNameInstance = 1;

            while (existingAttachmentNames.has(uniqueName)) {
                uniqueName = `${baseName} ${++baseNameInstance}`;
            }

            existingAttachmentNames.add(uniqueName);
            return uniqueName;
        };

        const getImageTransferDataFromUrl = async (url: string): Promise<ImageTransferData | undefined> => {
            const resource = URI.parse(url);

            if (IMAGE_DATA_REGEX.test(url)) {
                return { data: convertStringToUInt8Array(url), name: createDisplayName(), resource };
            }

            if (URL_REGEX.test(url)) {
                const data = await this.downloadImageAsUint8Array(url);
                if (data) {
                    return { data, name: createDisplayName(), resource, id: url };
                }
            }

            return undefined;
        };

        const getImageTransferDataFromFile = async (file: File): Promise<ImageTransferData | undefined> => {
            try {
                const buffer = await file.arrayBuffer();
                return { data: new Uint8Array(buffer), name: createDisplayName() };
            } catch (error) {
                this.logService.error('Error reading file:', error);
            }

            return undefined;
        };

        const imageTransferData: ImageTransferData[] = [];

        // Image Web File Drag and Drop
        const imageFiles = extractImageFilesFromDragEvent(e);
        if (imageFiles.length) {
            const imageTransferDataFromFiles = await Promise.all(
                imageFiles.map((file) => getImageTransferDataFromFile(file))
            );
            imageTransferData.push(...imageTransferDataFromFiles.filter((data) => !!data));
        }

        // Image Web URL Drag and Drop
        const imageUrls = extractUrlsFromDragEvent(e);
        if (imageUrls.length) {
            const imageTransferDataFromUrl = await Promise.all(imageUrls.map(getImageTransferDataFromUrl));
            imageTransferData.push(...imageTransferDataFromUrl.filter((data) => !!data));
        }

        return await this.chatAttachmentResolveService.resolveImageAttachContext(imageTransferData);
    }

    private setOverlay(target: HTMLElement, type: ChatDragAndDropType | undefined): void {
        // Remove any previous overlay text
        this.overlayText?.remove();
        this.overlayText = undefined;

        const { overlay } = this.overlays.get(target)!;
        const adoptedHint = this.adoptedHints.get(target);
        if (type === undefined) {
            this.adoptedHints.delete(target);
        } else if (adoptedHint !== undefined) {
            // Says what the hint over the input said before the input took the drag, as the hint said it
            this.overlayText = $('span.drop-overlay-label');
            renderFormattedText(adoptedHint, undefined, this.overlayText);
            overlay.appendChild(this.overlayText);
        } else {
            // Render the overlay text

            const iconAndtextElements = renderLabelWithIcons(
                `$(${Codicon.attachCompact.id}) ${this.getOverlayText(type)}`
            );
            const htmlElements = iconAndtextElements.map((element) => {
                if (typeof element === 'string') {
                    return $('span.overlay-text', undefined, element);
                }
                return element;
            });

            this.overlayText = $('span.attach-context-overlay-text.drop-overlay-label', undefined, ...htmlElements);
            overlay.appendChild(this.overlayText);
        }

        overlay.classList.toggle('visible', type !== undefined);
    }

    private getOverlayText(type: ChatDragAndDropType): string {
        const typeName = this.getDropTypeName(type);
        return localize('attacAsContext', 'Attach {0} as Context', typeName);
    }

    private updateOverlayStyles(overlay: HTMLElement): void {
        overlay.style.backgroundColor = this.getColor(this.styles.overlayBackground) || '';
        overlay.style.color = this.getColor(this.styles.listForeground) || '';
    }

    override updateStyles(): void {
        this.overlays.forEach((overlay) => this.updateOverlayStyles(overlay.overlay));
    }
}

function isShown(element: HTMLElement): boolean {
    const bounds = element.getBoundingClientRect();
    return bounds.width > 0 && bounds.height > 0;
}

function containsImageDragType(e: DragEvent): boolean {
    // Image detection should not have false positives, only false negatives are allowed
    if (containsDragType(e, 'image')) {
        return true;
    }

    if (containsDragType(e, DataTransfers.FILES)) {
        const files = e.dataTransfer?.files;
        if (files && files.length > 0) {
            return Array.from(files).some((file) => file.type.startsWith('image/'));
        }

        const items = e.dataTransfer?.items;
        if (items && items.length > 0) {
            return Array.from(items).some((item) => item.type.startsWith('image/'));
        }
    }

    return false;
}

function extractUrlsFromDragEvent(e: DragEvent, logService?: ILogService): string[] {
    const textUrl = e.dataTransfer?.getData('text/uri-list');
    if (textUrl) {
        try {
            const urls = UriList.parse(textUrl);
            if (urls.length > 0) {
                return urls;
            }
        } catch (error) {
            logService?.error('Error parsing URI list:', error);
            return [];
        }
    }

    return [];
}

function extractImageFilesFromDragEvent(e: DragEvent): File[] {
    const files = e.dataTransfer?.files;
    if (!files) {
        return [];
    }

    return Array.from(files).filter((file) => file.type.startsWith('image/'));
}
