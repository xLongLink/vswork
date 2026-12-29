/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { asArray, coalesce, isNonEmptyArray } from '@vswork/core/common/arrays.js';
import { decodeBase64, encodeBase64, VSBuffer } from '@vswork/core/common/buffer.js';
import { IStringDictionary } from '@vswork/core/common/collections.js';
import { IDataTransferFile, IDataTransferItem, UriList } from '@vswork/core/common/dataTransfer.js';
import { createSingleCallFunction } from '@vswork/core/common/functional.js';
import * as htmlContent from '@vswork/core/common/htmlContent.js';
import { DisposableStore } from '@vswork/core/common/lifecycle.js';
import { ResourceMap, ResourceSet } from '@vswork/core/common/map.js';
import * as marked from '@vswork/core/common/marked/marked.js';
import { parse, revive } from '@vswork/core/common/marshalling.js';
import { MarshalledId } from '@vswork/core/common/marshallingIds.js';
import { Mimes } from '@vswork/core/common/mime.js';
import { cloneAndChange } from '@vswork/core/common/objects.js';
import { OS } from '@vswork/core/common/platform.js';
import { IPrefixTreeNode, WellDefinedPrefixTree } from '@vswork/core/common/prefixTree.js';
import { basename } from '@vswork/core/common/resources.js';
import { ThemeIcon } from '@vswork/core/common/themables.js';
import {
    isArrayOf,
    isDefined,
    isEmptyObject,
    isNumber,
    isString,
    isStringArray,
    isUndefinedOrNull
} from '@vswork/core/common/types.js';
import { isUriComponents, URI, UriComponents } from '@vswork/core/common/uri.js';
import { IURITransformer } from '@vswork/core/common/uriIpc.js';
import { generateUuid } from '@vswork/core/common/uuid.js';
import { RenderLineNumbersType } from '@vswork/editor/common/config/editorOptions.js';
import { IPosition } from '@vswork/editor/common/core/position.js';
import * as editorRange from '@vswork/editor/common/core/range.js';
import { ISelection } from '@vswork/editor/common/core/selection.js';
import {
    IContentDecorationRenderOptions,
    IDecorationOptions,
    IDecorationRenderOptions,
    IThemeDecorationRenderOptions
} from '@vswork/editor/common/editorCommon.js';
import * as encodedTokenAttributes from '@vswork/editor/common/encodedTokenAttributes.js';
import * as languages from '@vswork/editor/common/languages.js';
import * as languageSelector from '@vswork/editor/common/languageSelector.js';
import { EndOfLineSequence, TrackedRangeStickiness } from '@vswork/editor/common/model.js';
import { type IParsedHookCommand } from '@vswork/platform/agentPlugins/common/pluginParsers.js';
import { ITextEditorOptions } from '@vswork/platform/editor/common/editor.js';
import { IExtensionDescription, IRelaxedExtensionDescription } from '@vswork/platform/extensions/common/extensions.js';
import { ILogService } from '@vswork/platform/log/common/log.js';
import {
    IMarkerData,
    IRelatedInformation,
    MarkerSeverity,
    MarkerTag
} from '@vswork/platform/markers/common/markers.js';
import { ProgressLocation as MainProgressLocation } from '@vswork/platform/progress/common/progress.js';
import { WorkbenchMode as InternalWorkbenchMode } from '@vswork/platform/workspace/common/workspace.js';
import type * as vscode from 'vscode';

import { DEFAULT_EDITOR_ASSOCIATION, SaveReason } from '../../common/editor.js';
import { IViewBadge } from '../../common/views.js';
import {
    ChatRequestToolReferenceEntry,
    IChatRequestVariableEntry,
    isElementVariableEntry,
    isImageVariableEntry,
    isPromptFileVariableEntry,
    isPromptTextVariableEntry
} from '../../contrib/chat/common/attachments/chatVariableEntries.js';
import { coerceImageBuffer } from '../../contrib/chat/common/chatImageExtraction.js';
import {
    IChatAgentMarkdownContentWithVulnerability,
    IChatAutoModeResolutionPart,
    IChatCodeCitation,
    IChatCommandButton,
    IChatConfirmation,
    IChatContentInlineReference,
    IChatContentReference,
    IChatExtensionsContent,
    IChatFollowup,
    IChatHookPart,
    IChatInfoMessage,
    IChatMarkdownContent,
    IChatMoveMessage,
    IChatMultiDiffDataSerialized,
    IChatProgressMessage,
    IChatPullRequestContent,
    IChatQuestionCarousel,
    IChatResponseCodeblockUriPart,
    IChatTaskDto,
    IChatTaskResult,
    IChatTerminalToolInvocationData,
    IChatTextEdit,
    IChatThinkingPart,
    IChatToolInvocationSerialized,
    IChatTreeData,
    IChatUserActionEvent,
    IChatVoiceProgressPart,
    IChatWarningMessage,
    IChatWorkspaceEdit
} from '../../contrib/chat/common/chatService/chatService.js';
import { ChatSessionStatus, IChatSessionItem } from '../../contrib/chat/common/chatSessionsService.js';
import { ChatAgentLocation } from '../../contrib/chat/common/constants.js';
import * as chatProvider from '../../contrib/chat/common/languageModels.js';
import {
    IChatMessageDataPart,
    IChatResponseDataPart,
    IChatResponsePromptTsxPart,
    IChatResponseTextPart
} from '../../contrib/chat/common/languageModels.js';
import { IChatRequestModeInstructions } from '../../contrib/chat/common/model/chatModel.js';
import { LocalChatSessionUri } from '../../contrib/chat/common/model/chatUri.js';
import { IChatAgentRequest, IChatAgentResult } from '../../contrib/chat/common/participants/chatAgents.js';
import { ChatRequestHooks, resolveEffectiveCommand } from '../../contrib/chat/common/promptSyntax/hookSchema.js';
import {
    IToolInvocationContext,
    IToolResult,
    IToolResultInputOutputDetails,
    IToolResultOutputDetails,
    ToolDataSource,
    ToolInvocationPresentation
} from '../../contrib/chat/common/tools/languageModelToolsService.js';
import { DebugTreeItemCollapsibleState, IDebugVisualizationTreeItem } from '../../contrib/debug/common/debug.js';
import {
    McpServerDefinition as McpServerDefinitionType,
    McpServerLaunch,
    McpServerTransportType
} from '../../contrib/mcp/common/mcpTypes.js';
import * as notebooks from '../../contrib/notebook/common/notebookCommon.js';
import { CellEditType } from '../../contrib/notebook/common/notebookCommon.js';
import { ICellRange } from '../../contrib/notebook/common/notebookRange.js';
import { InputValidationType } from '../../contrib/scm/common/scm.js';
import * as search from '../../contrib/search/common/search.js';
import { TestId } from '../../contrib/testing/common/testId.js';
import {
    CoverageDetails,
    denamespaceTestTag,
    DetailType,
    ICoverageCount,
    IFileCoverage,
    ISerializedTestResults,
    ITestErrorMessage,
    ITestItem,
    ITestRunProfileReference,
    ITestTag,
    namespaceTestTag,
    TestMessageType,
    TestResultItem,
    TestRunProfileBitset
} from '../../contrib/testing/common/testTypes.js';
import {
    AiSettingsSearchResult,
    AiSettingsSearchResultKind
} from '../../services/aiSettingsSearch/common/aiSettingsSearch.js';
import { EditorGroupColumn } from '../../services/editor/common/editorGroupColumn.js';
import { ACTIVE_GROUP, SIDE_GROUP } from '../../services/editor/common/editorService.js';
import { checkProposedApiEnabled, isProposedApiEnabled } from '../../services/extensions/common/extensions.js';
import { Dto, SerializableObjectWithBuffers } from '../../services/extensions/common/proxyIdentifier.js';
import * as extHostProtocol from './extHost.protocol.js';
import { CommandsConverter } from './extHostCommands.js';
import { getPrivateApiFor } from './extHostTestingPrivateApi.js';
import * as types from './extHostTypes.js';
import { LanguageModelDataPart, LanguageModelPromptTsxPart, LanguageModelTextPart } from './extHostTypes.js';

export interface ICommandsConverter {
    fromInternal(command: extHostProtocol.ICommandDto): vscode.Command | undefined;
    toInternal(
        command: vscode.Command | undefined,
        disposables: DisposableStore
    ): extHostProtocol.ICommandDto | undefined;
}

export interface PositionLike {
    line: number;
    character: number;
}

export interface RangeLike {
    start: PositionLike;
    end: PositionLike;
}

export interface SelectionLike extends RangeLike {
    anchor: PositionLike;
    active: PositionLike;
}
export const Selection = {
    to(this: void, selection: ISelection): types.Selection {
        const { selectionStartLineNumber, selectionStartColumn, positionLineNumber, positionColumn } = selection;
        const start = new types.Position(selectionStartLineNumber - 1, selectionStartColumn - 1);
        const end = new types.Position(positionLineNumber - 1, positionColumn - 1);
        return new types.Selection(start, end);
    },

    from(this: void, selection: SelectionLike): ISelection {
        const { anchor, active } = selection;
        return {
            selectionStartLineNumber: anchor.line + 1,
            selectionStartColumn: anchor.character + 1,
            positionLineNumber: active.line + 1,
            positionColumn: active.character + 1
        };
    }
};
export const Range = (() => {
    function from(range: undefined): undefined;
    function from(range: RangeLike): editorRange.IRange;
    function from(range: RangeLike | undefined): editorRange.IRange | undefined;
    function from(range: RangeLike | undefined): editorRange.IRange | undefined {
        if (!range) {
            return undefined;
        }
        const { start, end } = range;
        return {
            startLineNumber: start.line + 1,
            startColumn: start.character + 1,
            endLineNumber: end.line + 1,
            endColumn: end.character + 1
        };
    }

    function to(range: undefined): types.Range;
    function to(range: editorRange.IRange): types.Range;
    function to(range: editorRange.IRange | undefined): types.Range | undefined;
    function to(range: editorRange.IRange | undefined): types.Range | undefined {
        if (!range) {
            return undefined;
        }
        const { startLineNumber, startColumn, endLineNumber, endColumn } = range;
        return new types.Range(startLineNumber - 1, startColumn - 1, endLineNumber - 1, endColumn - 1);
    }
    return { from, to };
})();

export const Location = {
    from(this: void, location: vscode.Location): Dto<languages.Location> {
        return { uri: location.uri, range: Range.from(location.range) };
    },

    to(this: void, location: Dto<languages.Location>): vscode.Location {
        return new types.Location(URI.revive(location.uri), Range.to(location.range));
    }
};

export const TokenType = {
    to(this: void, type: encodedTokenAttributes.StandardTokenType): types.StandardTokenType {
        switch (type) {
            case encodedTokenAttributes.StandardTokenType.Comment:
                return types.StandardTokenType.Comment;
            case encodedTokenAttributes.StandardTokenType.Other:
                return types.StandardTokenType.Other;
            case encodedTokenAttributes.StandardTokenType.RegEx:
                return types.StandardTokenType.RegEx;
            case encodedTokenAttributes.StandardTokenType.String:
                return types.StandardTokenType.String;
        }
    }
};

export const Position = {
    to(this: void, position: IPosition): types.Position {
        return new types.Position(position.lineNumber - 1, position.column - 1);
    },
    from(this: void, position: types.Position | vscode.Position): IPosition {
        return { lineNumber: position.line + 1, column: position.character + 1 };
    }
};

export const DocumentSelector = (() => {
    function from(
        value: vscode.DocumentSelector,
        uriTransformer?: IURITransformer,
        extension?: IExtensionDescription
    ): extHostProtocol.IDocumentFilterDto[] {
        return coalesce(asArray(value).map((sel) => _doTransformDocumentSelector(sel, uriTransformer, extension)));
    }

    function _doTransformDocumentSelector(
        selector: string | vscode.DocumentFilter,
        uriTransformer: IURITransformer | undefined,
        extension: IExtensionDescription | undefined
    ): extHostProtocol.IDocumentFilterDto | undefined {
        if (typeof selector === 'string') {
            return { $serialized: true, language: selector, isBuiltin: extension?.isBuiltin };
        }

        if (selector) {
            return {
                $serialized: true,
                language: selector.language,
                scheme: _transformScheme(selector.scheme, uriTransformer),
                pattern: GlobPattern.from(selector.pattern) ?? undefined,
                exclusive: selector.exclusive,
                notebookType: selector.notebookType,
                isBuiltin: extension?.isBuiltin
            };
        }

        return undefined;
    }

    function _transformScheme(
        scheme: string | undefined,
        uriTransformer: IURITransformer | undefined
    ): string | undefined {
        if (uriTransformer && typeof scheme === 'string') {
            return uriTransformer.transformOutgoingScheme(scheme);
        }
        return scheme;
    }
    return { from };
})();

export const TabSelector = (() => {
    function isViewTypeSelector(value: vscode.TabSelector): value is { viewType: string } {
        return (value as { viewType?: string }).viewType !== undefined;
    }

    function from(
        value: vscode.TabSelector,
        uriTransformer?: IURITransformer,
        extension?: IExtensionDescription
    ): extHostProtocol.ITabSelectorDto {
        if (isViewTypeSelector(value)) {
            return { viewType: value.viewType };
        }
        return { uri: DocumentSelector.from(value.uri, uriTransformer, extension) };
    }
    return { from };
})();

export const DiagnosticTag = {
    from(this: void, value: types.DiagnosticTag): MarkerTag | undefined {
        switch (value) {
            case types.DiagnosticTag.Unnecessary:
                return MarkerTag.Unnecessary;
            case types.DiagnosticTag.Deprecated:
                return MarkerTag.Deprecated;
            default:
                return undefined;
        }
    },
    to(this: void, value: MarkerTag): vscode.DiagnosticTag | undefined {
        switch (value) {
            case MarkerTag.Unnecessary:
                return types.DiagnosticTag.Unnecessary;
            case MarkerTag.Deprecated:
                return types.DiagnosticTag.Deprecated;
            default:
                return undefined;
        }
    }
};

export const Diagnostic = {
    from(this: void, value: vscode.Diagnostic): IMarkerData {
        let code: string | { value: string; target: URI } | undefined;

        if (value.code) {
            if (isString(value.code) || isNumber(value.code)) {
                code = String(value.code);
            } else {
                code = { value: String(value.code.value), target: value.code.target };
            }
        }

        return {
            ...Range.from(value.range),
            message: value.message,
            source: value.source,
            code,
            severity: DiagnosticSeverity.from(value.severity),
            relatedInformation:
                value.relatedInformation && value.relatedInformation.map(DiagnosticRelatedInformation.from),
            tags: Array.isArray(value.tags) ? coalesce(value.tags.map(DiagnosticTag.from)) : undefined
        };
    },

    to(this: void, value: IMarkerData): vscode.Diagnostic {
        const res = new types.Diagnostic(Range.to(value), value.message, DiagnosticSeverity.to(value.severity));
        res.source = value.source;
        res.code = isString(value.code) ? value.code : value.code?.value;
        res.relatedInformation =
            value.relatedInformation && value.relatedInformation.map(DiagnosticRelatedInformation.to);
        res.tags = value.tags && coalesce(value.tags.map(DiagnosticTag.to));
        return res;
    }
};

export const DiagnosticRelatedInformation = {
    from(this: void, value: vscode.DiagnosticRelatedInformation): IRelatedInformation {
        return { ...Range.from(value.location.range), message: value.message, resource: value.location.uri };
    },
    to(this: void, value: IRelatedInformation): types.DiagnosticRelatedInformation {
        return new types.DiagnosticRelatedInformation(
            new types.Location(value.resource, Range.to(value)),
            value.message
        );
    }
};
export const DiagnosticSeverity = {
    from(this: void, value: types.DiagnosticSeverity): MarkerSeverity {
        switch (value) {
            case types.DiagnosticSeverity.Error:
                return MarkerSeverity.Error;
            case types.DiagnosticSeverity.Warning:
                return MarkerSeverity.Warning;
            case types.DiagnosticSeverity.Information:
                return MarkerSeverity.Info;
            case types.DiagnosticSeverity.Hint:
                return MarkerSeverity.Hint;
            default:
                return MarkerSeverity.Error;
        }
    },

    to(this: void, value: MarkerSeverity): types.DiagnosticSeverity {
        switch (value) {
            case MarkerSeverity.Info:
                return types.DiagnosticSeverity.Information;
            case MarkerSeverity.Warning:
                return types.DiagnosticSeverity.Warning;
            case MarkerSeverity.Error:
                return types.DiagnosticSeverity.Error;
            case MarkerSeverity.Hint:
                return types.DiagnosticSeverity.Hint;
            default:
                return types.DiagnosticSeverity.Error;
        }
    }
};

export const ViewColumn = {
    from(this: void, column?: types.ViewColumn): EditorGroupColumn {
        if (typeof column === 'number' && column >= types.ViewColumn.One) {
            return column - 1; // adjust zero index (ViewColumn.ONE => 0)
        }

        if (column === types.ViewColumn.Beside) {
            return SIDE_GROUP;
        }

        return ACTIVE_GROUP; // default is always the active group
    },

    to(this: void, position: EditorGroupColumn): vscode.ViewColumn {
        if (typeof position === 'number' && position >= 0) {
            return position + 1; // adjust to index (ViewColumn.ONE => 1)
        }

        throw new Error(`invalid 'EditorGroupColumn'`);
    }
};

function isDecorationOptions(something: unknown): something is vscode.DecorationOptions {
    return (
        typeof something === 'object' &&
        something !== null &&
        'range' in something &&
        typeof something.range !== 'undefined'
    );
}

export function isDecorationOptionsArr(
    something: vscode.Range[] | vscode.DecorationOptions[]
): something is vscode.DecorationOptions[] {
    if (something.length === 0) {
        return true;
    }
    return !!isDecorationOptions(something[0]);
}

export const MarkdownString = (() => {
    function fromMany(markup: (vscode.MarkdownString | vscode.MarkedString)[]): htmlContent.IMarkdownString[] {
        return markup.map(MarkdownString.from);
    }

    interface Codeblock {
        language: string;
        value: string;
    }

    function isCodeblock(thing: unknown): thing is Codeblock {
        return (
            thing !== null &&
            typeof thing === 'object' &&
            typeof (<Codeblock>thing).language === 'string' &&
            typeof (<Codeblock>thing).value === 'string'
        );
    }

    function from(markup: vscode.MarkdownString | vscode.MarkedString): htmlContent.IMarkdownString {
        let res: htmlContent.IMarkdownString;
        if (isCodeblock(markup)) {
            const { language, value } = markup;
            res = { value: '```' + language + '\n' + value + '\n```\n' };
        } else if (types.MarkdownString.isMarkdownString(markup)) {
            res = {
                value: markup.value,
                isTrusted: markup.isTrusted,
                supportThemeIcons: markup.supportThemeIcons,
                supportHtml: markup.supportHtml,
                supportAlertSyntax: markup.supportAlertSyntax,
                baseUri: markup.baseUri
            };
        } else if (typeof markup === 'string') {
            res = { value: markup };
        } else {
            res = { value: '' };
        }

        // extract uris into a separate object
        const resUris: { [href: string]: UriComponents } = Object.create(null) as Record<string, UriComponents>;
        res.uris = resUris;

        const collectUri = ({ href }: { href: string }): string => {
            try {
                let uri = URI.parse(href, true);
                uri = uri.with({ query: _uriMassage(uri.query, resUris) });
                resUris[href] = uri;
            } catch {
                // ignore
            }
            return '';
        };

        void marked.marked.walkTokens(marked.marked.lexer(res.value), (token) => {
            if (token.type === 'link' && typeof token.href === 'string') {
                collectUri({ href: token.href });
            } else if (token.type === 'image') {
                if (typeof token.href === 'string') {
                    collectUri(htmlContent.parseHrefAndDimensions(token.href));
                }
            }
        });

        return res;
    }

    function _uriMassage(part: string, bucket: { [n: string]: UriComponents }): string {
        if (!part) {
            return part;
        }
        let data: unknown;
        try {
            data = parse(part);
        } catch {
            // ignore
        }
        if (!data) {
            return part;
        }
        let changed = false;
        data = cloneAndChange(data, (value) => {
            if (URI.isUri(value)) {
                const key = `__uri_${Math.random().toString(16).slice(2, 8)}`;
                bucket[key] = value;
                changed = true;
                return key;
            } else {
                return undefined;
            }
        });

        if (!changed) {
            return part;
        }

        return JSON.stringify(data);
    }

    function to(value: htmlContent.IMarkdownString): vscode.MarkdownString {
        const result = new types.MarkdownString(value.value, value.supportThemeIcons);
        result.isTrusted = value.isTrusted;
        result.supportHtml = value.supportHtml;
        result.supportAlertSyntax = value.supportAlertSyntax;
        result.baseUri = value.baseUri ? URI.from(value.baseUri) : undefined;
        return result;
    }

    function fromStrict(
        value: string | vscode.MarkdownString | undefined | null
    ): undefined | string | htmlContent.IMarkdownString {
        if (!value) {
            return undefined;
        }
        return typeof value === 'string' ? value : MarkdownString.from(value);
    }
    return { fromMany, from, to, fromStrict };
})();

export function fromRangeOrRangeWithMessage(ranges: vscode.Range[] | vscode.DecorationOptions[]): IDecorationOptions[] {
    if (isDecorationOptionsArr(ranges)) {
        return ranges.map((r): IDecorationOptions => {
            return {
                range: Range.from(r.range),
                hoverMessage: Array.isArray(r.hoverMessage)
                    ? MarkdownString.fromMany(r.hoverMessage)
                    : r.hoverMessage
                      ? MarkdownString.from(r.hoverMessage)
                      : undefined,
                renderOptions: r.renderOptions as IDecorationOptions['renderOptions']
            };
        });
    } else {
        return ranges.map((r): IDecorationOptions => {
            return { range: Range.from(r) };
        });
    }
}

export function pathOrURIToURI(value: string | URI): URI {
    if (typeof value === 'undefined') {
        return value;
    }
    if (typeof value === 'string') {
        return URI.file(value);
    } else {
        return value;
    }
}

export const ThemableDecorationAttachmentRenderOptions = {
    from(this: void, options: vscode.ThemableDecorationAttachmentRenderOptions): IContentDecorationRenderOptions {
        if (typeof options === 'undefined') {
            return options;
        }
        return {
            contentText: options.contentText,
            contentIconPath: options.contentIconPath ? pathOrURIToURI(options.contentIconPath) : undefined,
            border: options.border,
            borderColor: options.borderColor,
            fontStyle: options.fontStyle,
            fontWeight: options.fontWeight,
            textDecoration: options.textDecoration,
            color: options.color,
            backgroundColor: options.backgroundColor,
            margin: options.margin,
            width: options.width,
            height: options.height
        };
    }
};

export const ThemableDecorationRenderOptions = {
    from(this: void, options: vscode.ThemableDecorationRenderOptions): IThemeDecorationRenderOptions {
        if (typeof options === 'undefined') {
            return options;
        }
        return {
            backgroundColor: options.backgroundColor,
            outline: options.outline,
            outlineColor: options.outlineColor,
            outlineStyle: options.outlineStyle,
            outlineWidth: options.outlineWidth,
            border: options.border,
            borderColor: options.borderColor,
            borderRadius: options.borderRadius,
            borderSpacing: options.borderSpacing,
            borderStyle: options.borderStyle,
            borderWidth: options.borderWidth,
            fontStyle: options.fontStyle,
            fontWeight: options.fontWeight,
            textDecoration: options.textDecoration,
            cursor: options.cursor,
            color: options.color,
            opacity: options.opacity,
            letterSpacing: options.letterSpacing,
            gutterIconPath: options.gutterIconPath ? pathOrURIToURI(options.gutterIconPath) : undefined,
            gutterIconSize: options.gutterIconSize,
            overviewRulerColor: options.overviewRulerColor,
            before: options.before ? ThemableDecorationAttachmentRenderOptions.from(options.before) : undefined,
            after: options.after ? ThemableDecorationAttachmentRenderOptions.from(options.after) : undefined
        };
    }
};

export const DecorationRangeBehavior = {
    from(this: void, value: types.DecorationRangeBehavior): TrackedRangeStickiness {
        if (typeof value === 'undefined') {
            return value;
        }
        switch (value) {
            case types.DecorationRangeBehavior.OpenOpen:
                return TrackedRangeStickiness.AlwaysGrowsWhenTypingAtEdges;
            case types.DecorationRangeBehavior.ClosedClosed:
                return TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges;
            case types.DecorationRangeBehavior.OpenClosed:
                return TrackedRangeStickiness.GrowsOnlyWhenTypingBefore;
            case types.DecorationRangeBehavior.ClosedOpen:
                return TrackedRangeStickiness.GrowsOnlyWhenTypingAfter;
        }
    }
};

export const DecorationRenderOptions = {
    from(this: void, options: vscode.DecorationRenderOptions): IDecorationRenderOptions {
        return {
            isWholeLine: options.isWholeLine,
            rangeBehavior: options.rangeBehavior ? DecorationRangeBehavior.from(options.rangeBehavior) : undefined,
            overviewRulerLane: options.overviewRulerLane,
            light: options.light ? ThemableDecorationRenderOptions.from(options.light) : undefined,
            dark: options.dark ? ThemableDecorationRenderOptions.from(options.dark) : undefined,

            backgroundColor: options.backgroundColor,
            outline: options.outline,
            outlineColor: options.outlineColor,
            outlineStyle: options.outlineStyle,
            outlineWidth: options.outlineWidth,
            border: options.border,
            borderColor: options.borderColor,
            borderRadius: options.borderRadius,
            borderSpacing: options.borderSpacing,
            borderStyle: options.borderStyle,
            borderWidth: options.borderWidth,
            fontStyle: options.fontStyle,
            fontWeight: options.fontWeight,
            textDecoration: options.textDecoration,
            cursor: options.cursor,
            color: options.color,
            opacity: options.opacity,
            letterSpacing: options.letterSpacing,
            gutterIconPath: options.gutterIconPath ? pathOrURIToURI(options.gutterIconPath) : undefined,
            gutterIconSize: options.gutterIconSize,
            overviewRulerColor: options.overviewRulerColor,
            before: options.before ? ThemableDecorationAttachmentRenderOptions.from(options.before) : undefined,
            after: options.after ? ThemableDecorationAttachmentRenderOptions.from(options.after) : undefined
        };
    }
};

export const TextEdit = {
    from(this: void, edit: vscode.TextEdit): languages.TextEdit {
        return { text: edit.newText, eol: edit.newEol && EndOfLine.from(edit.newEol), range: Range.from(edit.range) };
    },

    to(this: void, edit: languages.TextEdit): types.TextEdit {
        const result = new types.TextEdit(Range.to(edit.range), edit.text);
        result.newEol = (typeof edit.eol === 'undefined' ? undefined : EndOfLine.to(edit.eol))!;
        return result;
    }
};

export interface IVersionInformationProvider {
    getTextDocumentVersion(uri: URI): number | undefined;
    getNotebookDocumentVersion(uri: URI): number | undefined;
}
export const WorkspaceEdit = {
    from(
        this: void,
        value: vscode.WorkspaceEdit,
        versionInfo?: IVersionInformationProvider
    ): extHostProtocol.IWorkspaceEditDto {
        const result: extHostProtocol.IWorkspaceEditDto = { edits: [] };

        if (value instanceof types.WorkspaceEdit) {
            // collect all files that are to be created so that their version
            // information (in case they exist as text model already) can be ignored
            const toCreate = new ResourceSet();
            for (const entry of value._allEntries()) {
                if (entry._type === types.FileEditType.File && URI.isUri(entry.to) && entry.from === undefined) {
                    toCreate.add(entry.to);
                }
            }

            for (const entry of value._allEntries()) {
                if (entry._type === types.FileEditType.File) {
                    let contents:
                        { type: 'base64'; value: string } | { type: 'dataTransferItem'; id: string } | undefined;
                    if (entry.options?.contents) {
                        if (ArrayBuffer.isView(entry.options.contents)) {
                            contents = { type: 'base64', value: encodeBase64(VSBuffer.wrap(entry.options.contents)) };
                        } else {
                            contents = {
                                type: 'dataTransferItem',
                                id: (entry.options.contents as types.DataTransferFile)._itemId
                            };
                        }
                    }

                    // file operation
                    result.edits.push({
                        oldResource: entry.from,
                        newResource: entry.to,
                        options: { ...entry.options, contents },
                        metadata: entry.metadata
                    });
                } else if (entry._type === types.FileEditType.Text) {
                    // text edits
                    result.edits.push({
                        resource: entry.uri,
                        textEdit: TextEdit.from(entry.edit),
                        versionId: !toCreate.has(entry.uri)
                            ? versionInfo?.getTextDocumentVersion(entry.uri)
                            : undefined,
                        metadata: entry.metadata
                    });
                } else if (entry._type === types.FileEditType.Snippet) {
                    result.edits.push({
                        resource: entry.uri,
                        textEdit: {
                            range: Range.from(entry.range),
                            text: entry.edit.value,
                            insertAsSnippet: true,
                            keepWhitespace: entry.keepWhitespace
                        },
                        versionId: !toCreate.has(entry.uri)
                            ? versionInfo?.getTextDocumentVersion(entry.uri)
                            : undefined,
                        metadata: entry.metadata
                    });
                } else if (entry._type === types.FileEditType.Cell) {
                    // cell edit
                    result.edits.push({
                        metadata: entry.metadata,
                        resource: entry.uri,
                        cellEdit: entry.edit,
                        notebookVersionId: versionInfo?.getNotebookDocumentVersion(entry.uri)
                    });
                } else if (entry._type === types.FileEditType.CellReplace) {
                    // cell replace
                    result.edits.push({
                        metadata: entry.metadata,
                        resource: entry.uri,
                        notebookVersionId: versionInfo?.getNotebookDocumentVersion(entry.uri),
                        cellEdit: {
                            editType: notebooks.CellEditType.Replace,
                            index: entry.index,
                            count: entry.count,
                            cells: entry.cells.map(NotebookCellData.from)
                        }
                    });
                }
            }
        }
        return result;
    },

    to(this: void, value: extHostProtocol.IWorkspaceEditDto) {
        const result = new types.WorkspaceEdit();
        const edits = new ResourceMap<(types.TextEdit | types.SnippetTextEdit)[]>();
        for (const edit of value.edits) {
            if ((<extHostProtocol.IWorkspaceTextEditDto>edit).textEdit) {
                const item = <extHostProtocol.IWorkspaceTextEditDto>edit;
                const uri = URI.revive(item.resource);
                const range = Range.to(item.textEdit.range);
                const text = item.textEdit.text;
                const isSnippet = item.textEdit.insertAsSnippet;

                let editOrSnippetTest: types.TextEdit | types.SnippetTextEdit;
                if (isSnippet) {
                    editOrSnippetTest = types.SnippetTextEdit.replace(range, new types.SnippetString(text));
                    editOrSnippetTest.keepWhitespace = item.textEdit.keepWhitespace;
                } else {
                    editOrSnippetTest = types.TextEdit.replace(range, text);
                }

                const array = edits.get(uri);
                if (!array) {
                    edits.set(uri, [editOrSnippetTest]);
                } else {
                    array.push(editOrSnippetTest);
                }
            } else {
                result.renameFile(
                    URI.revive((<extHostProtocol.IWorkspaceFileEditDto>edit).oldResource!),
                    URI.revive((<extHostProtocol.IWorkspaceFileEditDto>edit).newResource!),
                    (<extHostProtocol.IWorkspaceFileEditDto>edit).options
                );
            }
        }

        for (const [uri, array] of edits) {
            result.set(uri, array);
        }
        return result;
    }
};

export const SymbolKind = (() => {
    const _fromMapping: { [kind: number]: languages.SymbolKind } = Object.create(null) as Record<
        number,
        languages.SymbolKind
    >;
    _fromMapping[types.SymbolKind.File] = languages.SymbolKind.File;
    _fromMapping[types.SymbolKind.Module] = languages.SymbolKind.Module;
    _fromMapping[types.SymbolKind.Namespace] = languages.SymbolKind.Namespace;
    _fromMapping[types.SymbolKind.Package] = languages.SymbolKind.Package;
    _fromMapping[types.SymbolKind.Class] = languages.SymbolKind.Class;
    _fromMapping[types.SymbolKind.Method] = languages.SymbolKind.Method;
    _fromMapping[types.SymbolKind.Property] = languages.SymbolKind.Property;
    _fromMapping[types.SymbolKind.Field] = languages.SymbolKind.Field;
    _fromMapping[types.SymbolKind.Constructor] = languages.SymbolKind.Constructor;
    _fromMapping[types.SymbolKind.Enum] = languages.SymbolKind.Enum;
    _fromMapping[types.SymbolKind.Interface] = languages.SymbolKind.Interface;
    _fromMapping[types.SymbolKind.Function] = languages.SymbolKind.Function;
    _fromMapping[types.SymbolKind.Variable] = languages.SymbolKind.Variable;
    _fromMapping[types.SymbolKind.Constant] = languages.SymbolKind.Constant;
    _fromMapping[types.SymbolKind.String] = languages.SymbolKind.String;
    _fromMapping[types.SymbolKind.Number] = languages.SymbolKind.Number;
    _fromMapping[types.SymbolKind.Boolean] = languages.SymbolKind.Boolean;
    _fromMapping[types.SymbolKind.Array] = languages.SymbolKind.Array;
    _fromMapping[types.SymbolKind.Object] = languages.SymbolKind.Object;
    _fromMapping[types.SymbolKind.Key] = languages.SymbolKind.Key;
    _fromMapping[types.SymbolKind.Null] = languages.SymbolKind.Null;
    _fromMapping[types.SymbolKind.EnumMember] = languages.SymbolKind.EnumMember;
    _fromMapping[types.SymbolKind.Struct] = languages.SymbolKind.Struct;
    _fromMapping[types.SymbolKind.Event] = languages.SymbolKind.Event;
    _fromMapping[types.SymbolKind.Operator] = languages.SymbolKind.Operator;
    _fromMapping[types.SymbolKind.TypeParameter] = languages.SymbolKind.TypeParameter;

    function from(kind: vscode.SymbolKind): languages.SymbolKind {
        return typeof _fromMapping[kind] === 'number' ? _fromMapping[kind] : languages.SymbolKind.Property;
    }

    function to(kind: languages.SymbolKind): vscode.SymbolKind {
        for (const k in _fromMapping) {
            if (_fromMapping[k] === kind) {
                return Number(k);
            }
        }
        return types.SymbolKind.Property;
    }
    return { from, to };
})();

export const SymbolTag = {
    from(this: void, kind: types.SymbolTag): languages.SymbolTag {
        switch (kind) {
            case types.SymbolTag.Deprecated:
                return languages.SymbolTag.Deprecated;
        }
    },

    to(this: void, kind: languages.SymbolTag): types.SymbolTag {
        switch (kind) {
            case languages.SymbolTag.Deprecated:
                return types.SymbolTag.Deprecated;
        }
    }
};

export const WorkspaceSymbol = {
    from(this: void, info: vscode.SymbolInformation): search.IWorkspaceSymbol {
        return {
            name: info.name,
            kind: SymbolKind.from(info.kind),
            tags: info.tags && info.tags.map(SymbolTag.from),
            containerName: info.containerName,
            location: location.from(info.location)
        };
    },
    to(this: void, info: search.IWorkspaceSymbol): types.SymbolInformation {
        const result = new types.SymbolInformation(
            info.name,
            SymbolKind.to(info.kind),
            info.containerName,
            location.to(info.location)
        );
        result.tags = info.tags && info.tags.map(SymbolTag.to);
        return result;
    }
};

export const DocumentSymbol = (() => {
    function from(info: vscode.DocumentSymbol): languages.DocumentSymbol {
        const result: languages.DocumentSymbol = {
            name: info.name || '!!MISSING: name!!',
            detail: info.detail,
            range: Range.from(info.range),
            selectionRange: Range.from(info.selectionRange),
            kind: SymbolKind.from(info.kind),
            tags: info.tags?.map(SymbolTag.from) ?? []
        };
        if (info.children) {
            result.children = info.children.map(from);
        }
        return result;
    }
    function to(info: languages.DocumentSymbol): types.DocumentSymbol {
        const result = new types.DocumentSymbol(
            info.name,
            info.detail,
            SymbolKind.to(info.kind),
            Range.to(info.range),
            Range.to(info.selectionRange)
        );
        if (isNonEmptyArray(info.tags)) {
            result.tags = info.tags.map(SymbolTag.to);
        }
        if (info.children) {
            result.children = info.children.map(to);
        }
        return result;
    }
    return { from, to };
})();

export const StructuralDiffContext = {
    to(this: void, context: languages.StructuralDiffContext): vscode.StructuralDiffContext {
        return {
            changes: context.changes.map((change) => ({
                originalRange: Range.to(change.originalRange),
                modifiedRange: Range.to(change.modifiedRange)
            }))
        };
    }
};

export const StructuralDiff = (() => {
    /**
     * Converts the result of a provider. The main thread validates the result, so values are passed on unchanged or
     * checked before they are converted, because a conversion must not turn an invalid value into a valid one.
     */
    function from(diff: vscode.StructuralDiff): languages.StructuralDiff {
        return { root: nodeFrom(diff.root), isIncomplete: diff.isIncomplete };
    }

    function nodeFrom(node: vscode.StructuralDiffNode): languages.StructuralDiffNode {
        return {
            id: node.id,
            originalItem: node.originalItem && itemFrom(node, 'original', node.originalItem),
            modifiedItem: node.modifiedItem && itemFrom(node, 'modified', node.modifiedItem),
            originalChanges: node.originalChanges.map((coverage) => coverageFrom(node, 'original', coverage)),
            modifiedChanges: node.modifiedChanges.map((coverage) => coverageFrom(node, 'modified', coverage)),
            // Only a missing list means no children, so that null does not become a valid value.
            children: node.children === undefined ? [] : node.children.map(nodeFrom)
        };
    }

    function itemFrom(
        node: vscode.StructuralDiffNode,
        side: 'original' | 'modified',
        item: vscode.StructuralDiffItem
    ): languages.StructuralDiffItem {
        // SymbolKind.from turns unknown kinds and numeric strings, such as '0', into valid kinds.
        if (typeof item.kind !== 'number' || typeof types.SymbolKind[item.kind] !== 'string') {
            throw new Error(`Invalid structural diff: node '${node.id}' has an invalid ${side} item kind`);
        }
        return {
            name: item.name,
            detail: item.detail,
            kind: SymbolKind.from(item.kind),
            range: rangeFrom(node, `${side} item range`, item.range),
            selectionRange: item.selectionRange && rangeFrom(node, `${side} selection range`, item.selectionRange)
        };
    }

    function coverageFrom(
        node: vscode.StructuralDiffNode,
        side: 'original' | 'modified',
        coverage: vscode.StructuralDiffCoverage
    ): languages.StructuralDiffCoverage {
        return {
            textChangeIndex: coverage.textChangeIndex,
            range: rangeFrom(node, `${side} change range`, coverage.range),
            classification: coverage.classification,
            tags: Array.isArray(coverage.tags) ? coverage.tags.slice() : coverage.tags
        };
    }

    function rangeFrom(node: vscode.StructuralDiffNode, description: string, range: vscode.Range): editorRange.IRange {
        // Range.from turns lines and characters that are not numbers, such as null, into numbers.
        if (!types.Range.isRange(range)) {
            throw new Error(`Invalid structural diff: node '${node.id}' has an invalid ${description}`);
        }
        return Range.from(range);
    }

    function to(result: languages.StructuralDiffResult): vscode.StructuralDiffResult {
        return {
            root: nodeTo(result.root),
            isIncomplete: result.isIncomplete,
            context: StructuralDiffContext.to(result.context)
        };
    }

    function nodeTo(node: languages.StructuralDiffNode): vscode.StructuralDiffNode {
        return {
            id: node.id,
            originalItem: node.originalItem && itemTo(node.originalItem),
            modifiedItem: node.modifiedItem && itemTo(node.modifiedItem),
            originalChanges: node.originalChanges.map(coverageTo),
            modifiedChanges: node.modifiedChanges.map(coverageTo),
            children: node.children.map(nodeTo)
        };
    }

    function itemTo(item: languages.StructuralDiffItem): vscode.StructuralDiffItem {
        return {
            name: item.name,
            detail: item.detail,
            kind: SymbolKind.to(item.kind),
            range: Range.to(item.range),
            selectionRange: item.selectionRange && Range.to(item.selectionRange)
        };
    }

    function coverageTo(coverage: languages.StructuralDiffCoverage): vscode.StructuralDiffCoverage {
        return {
            textChangeIndex: coverage.textChangeIndex,
            range: Range.to(coverage.range),
            classification: coverage.classification,
            tags: coverage.tags?.slice()
        };
    }
    return { from, to };
})();

export const CallHierarchyItem = {
    to(this: void, item: extHostProtocol.ICallHierarchyItemDto): types.CallHierarchyItem {
        const result = new types.CallHierarchyItem(
            SymbolKind.to(item.kind),
            item.name,
            item.detail || '',
            URI.revive(item.uri),
            Range.to(item.range),
            Range.to(item.selectionRange)
        );

        result._sessionId = item._sessionId;
        result._itemId = item._itemId;

        return result;
    },

    from(
        this: void,
        item: vscode.CallHierarchyItem,
        sessionId?: string,
        itemId?: string
    ): extHostProtocol.ICallHierarchyItemDto {
        sessionId = sessionId ?? (<types.CallHierarchyItem>item)._sessionId;
        itemId = itemId ?? (<types.CallHierarchyItem>item)._itemId;

        if (sessionId === undefined || itemId === undefined) {
            throw new Error('invalid item');
        }

        return {
            _sessionId: sessionId,
            _itemId: itemId,
            name: item.name,
            detail: item.detail,
            kind: SymbolKind.from(item.kind),
            uri: item.uri,
            range: Range.from(item.range),
            selectionRange: Range.from(item.selectionRange),
            tags: item.tags?.map(SymbolTag.from)
        };
    }
};

export const CallHierarchyIncomingCall = {
    to(this: void, item: extHostProtocol.IIncomingCallDto): types.CallHierarchyIncomingCall {
        return new types.CallHierarchyIncomingCall(
            CallHierarchyItem.to(item.from),
            item.fromRanges.map((r) => Range.to(r))
        );
    }
};

export const CallHierarchyOutgoingCall = {
    to(this: void, item: extHostProtocol.IOutgoingCallDto): types.CallHierarchyOutgoingCall {
        return new types.CallHierarchyOutgoingCall(
            CallHierarchyItem.to(item.to),
            item.fromRanges.map((r) => Range.to(r))
        );
    }
};

export const location = {
    from(this: void, value: vscode.Location): languages.Location {
        return { range: value.range && Range.from(value.range), uri: value.uri };
    },

    to(this: void, value: extHostProtocol.ILocationDto): types.Location {
        return new types.Location(URI.revive(value.uri), Range.to(value.range));
    }
};

export const DefinitionLink = {
    from(this: void, value: vscode.Location | vscode.DefinitionLink): languages.LocationLink {
        const definitionLink = <vscode.DefinitionLink>value;
        const location = <vscode.Location>value;
        return {
            originSelectionRange: definitionLink.originSelectionRange
                ? Range.from(definitionLink.originSelectionRange)
                : undefined,
            uri: definitionLink.targetUri ? definitionLink.targetUri : location.uri,
            range: Range.from(definitionLink.targetRange ? definitionLink.targetRange : location.range),
            targetSelectionRange: definitionLink.targetSelectionRange
                ? Range.from(definitionLink.targetSelectionRange)
                : undefined
        };
    },
    to(this: void, value: extHostProtocol.ILocationLinkDto): vscode.LocationLink {
        return {
            targetUri: URI.revive(value.uri),
            targetRange: Range.to(value.range),
            targetSelectionRange: value.targetSelectionRange ? Range.to(value.targetSelectionRange) : undefined,
            originSelectionRange: value.originSelectionRange ? Range.to(value.originSelectionRange) : undefined
        };
    }
};

export const Hover = {
    from(this: void, hover: vscode.VerboseHover): languages.Hover {
        const convertedHover: languages.Hover = {
            range: Range.from(hover.range),
            contents: MarkdownString.fromMany(hover.contents),
            canIncreaseVerbosity: hover.canIncreaseVerbosity,
            canDecreaseVerbosity: hover.canDecreaseVerbosity
        };
        return convertedHover;
    },

    to(this: void, info: languages.Hover): types.VerboseHover {
        const contents = info.contents.map(MarkdownString.to);
        const range = Range.to(info.range);
        const canIncreaseVerbosity = info.canIncreaseVerbosity;
        const canDecreaseVerbosity = info.canDecreaseVerbosity;
        return new types.VerboseHover(contents, range, canIncreaseVerbosity, canDecreaseVerbosity);
    }
};

export const EvaluatableExpression = {
    from(this: void, expression: vscode.EvaluatableExpression): languages.EvaluatableExpression {
        return { range: Range.from(expression.range), expression: expression.expression };
    },

    to(this: void, info: languages.EvaluatableExpression): types.EvaluatableExpression {
        return new types.EvaluatableExpression(Range.to(info.range), info.expression);
    }
};

export const InlineValue = {
    from(this: void, inlineValue: vscode.InlineValue): languages.InlineValue {
        if (inlineValue instanceof types.InlineValueText) {
            return {
                type: 'text',
                range: Range.from(inlineValue.range),
                text: inlineValue.text
            } satisfies languages.InlineValueText;
        } else if (inlineValue instanceof types.InlineValueVariableLookup) {
            return {
                type: 'variable',
                range: Range.from(inlineValue.range),
                variableName: inlineValue.variableName,
                caseSensitiveLookup: inlineValue.caseSensitiveLookup
            } satisfies languages.InlineValueVariableLookup;
        } else if (inlineValue instanceof types.InlineValueEvaluatableExpression) {
            return {
                type: 'expression',
                range: Range.from(inlineValue.range),
                expression: inlineValue.expression
            } satisfies languages.InlineValueExpression;
        } else {
            throw new Error(`Unknown 'InlineValue' type`);
        }
    },

    to(this: void, inlineValue: languages.InlineValue): vscode.InlineValue {
        switch (inlineValue.type) {
            case 'text':
                return { range: Range.to(inlineValue.range), text: inlineValue.text } satisfies vscode.InlineValueText;
            case 'variable':
                return {
                    range: Range.to(inlineValue.range),
                    variableName: inlineValue.variableName,
                    caseSensitiveLookup: inlineValue.caseSensitiveLookup
                } satisfies vscode.InlineValueVariableLookup;
            case 'expression':
                return {
                    range: Range.to(inlineValue.range),
                    expression: inlineValue.expression
                } satisfies vscode.InlineValueEvaluatableExpression;
        }
    }
};

export const InlineValueContext = {
    from(this: void, inlineValueContext: vscode.InlineValueContext): extHostProtocol.IInlineValueContextDto {
        return { frameId: inlineValueContext.frameId, stoppedLocation: Range.from(inlineValueContext.stoppedLocation) };
    },

    to(this: void, inlineValueContext: extHostProtocol.IInlineValueContextDto): types.InlineValueContext {
        return new types.InlineValueContext(inlineValueContext.frameId, Range.to(inlineValueContext.stoppedLocation));
    }
};

export const DocumentHighlight = {
    from(this: void, documentHighlight: vscode.DocumentHighlight): languages.DocumentHighlight {
        return { range: Range.from(documentHighlight.range), kind: documentHighlight.kind };
    },
    to(this: void, occurrence: languages.DocumentHighlight): types.DocumentHighlight {
        return new types.DocumentHighlight(Range.to(occurrence.range), occurrence.kind);
    }
};

export const MultiDocumentHighlight = {
    from(this: void, multiDocumentHighlight: vscode.MultiDocumentHighlight): languages.MultiDocumentHighlight {
        return {
            uri: multiDocumentHighlight.uri,
            highlights: multiDocumentHighlight.highlights.map(DocumentHighlight.from)
        };
    },

    to(this: void, multiDocumentHighlight: languages.MultiDocumentHighlight): types.MultiDocumentHighlight {
        return new types.MultiDocumentHighlight(
            URI.revive(multiDocumentHighlight.uri),
            multiDocumentHighlight.highlights.map(DocumentHighlight.to)
        );
    }
};

export const CompletionTriggerKind = {
    to(this: void, kind: languages.CompletionTriggerKind) {
        switch (kind) {
            case languages.CompletionTriggerKind.TriggerCharacter:
                return types.CompletionTriggerKind.TriggerCharacter;
            case languages.CompletionTriggerKind.TriggerForIncompleteCompletions:
                return types.CompletionTriggerKind.TriggerForIncompleteCompletions;
            case languages.CompletionTriggerKind.Invoke:
            default:
                return types.CompletionTriggerKind.Invoke;
        }
    }
};

export const CompletionContext = {
    to(this: void, context: languages.CompletionContext): types.CompletionContext {
        return {
            triggerKind: CompletionTriggerKind.to(context.triggerKind),
            triggerCharacter: context.triggerCharacter
        };
    }
};

export const CompletionItemTag = {
    from(this: void, kind: types.CompletionItemTag): languages.CompletionItemTag {
        switch (kind) {
            case types.CompletionItemTag.Deprecated:
                return languages.CompletionItemTag.Deprecated;
        }
    },

    to(this: void, kind: languages.CompletionItemTag): types.CompletionItemTag {
        switch (kind) {
            case languages.CompletionItemTag.Deprecated:
                return types.CompletionItemTag.Deprecated;
        }
    }
};

export const CompletionCommand = {
    from(
        this: void,
        c: vscode.Command | { command: vscode.Command; icon: vscode.ThemeIcon },
        converter: CommandsConverter,
        disposables: DisposableStore
    ): { command: extHostProtocol.ICommandDto; icon?: languages.IconPath } {
        if ('icon' in c && 'command' in c) {
            return { command: converter.toInternal(c.command, disposables), icon: IconPath.fromThemeIcon(c.icon) };
        }
        return { command: converter.toInternal(c, disposables) };
    }
};

export const CompletionItemKind = (() => {
    const _from = new Map<types.CompletionItemKind, languages.CompletionItemKind>([
        [types.CompletionItemKind.Method, languages.CompletionItemKind.Method],
        [types.CompletionItemKind.Function, languages.CompletionItemKind.Function],
        [types.CompletionItemKind.Constructor, languages.CompletionItemKind.Constructor],
        [types.CompletionItemKind.Field, languages.CompletionItemKind.Field],
        [types.CompletionItemKind.Variable, languages.CompletionItemKind.Variable],
        [types.CompletionItemKind.Class, languages.CompletionItemKind.Class],
        [types.CompletionItemKind.Interface, languages.CompletionItemKind.Interface],
        [types.CompletionItemKind.Struct, languages.CompletionItemKind.Struct],
        [types.CompletionItemKind.Module, languages.CompletionItemKind.Module],
        [types.CompletionItemKind.Property, languages.CompletionItemKind.Property],
        [types.CompletionItemKind.Unit, languages.CompletionItemKind.Unit],
        [types.CompletionItemKind.Value, languages.CompletionItemKind.Value],
        [types.CompletionItemKind.Constant, languages.CompletionItemKind.Constant],
        [types.CompletionItemKind.Enum, languages.CompletionItemKind.Enum],
        [types.CompletionItemKind.EnumMember, languages.CompletionItemKind.EnumMember],
        [types.CompletionItemKind.Keyword, languages.CompletionItemKind.Keyword],
        [types.CompletionItemKind.Snippet, languages.CompletionItemKind.Snippet],
        [types.CompletionItemKind.Text, languages.CompletionItemKind.Text],
        [types.CompletionItemKind.Color, languages.CompletionItemKind.Color],
        [types.CompletionItemKind.File, languages.CompletionItemKind.File],
        [types.CompletionItemKind.Reference, languages.CompletionItemKind.Reference],
        [types.CompletionItemKind.Folder, languages.CompletionItemKind.Folder],
        [types.CompletionItemKind.Event, languages.CompletionItemKind.Event],
        [types.CompletionItemKind.Operator, languages.CompletionItemKind.Operator],
        [types.CompletionItemKind.TypeParameter, languages.CompletionItemKind.TypeParameter],
        [types.CompletionItemKind.Issue, languages.CompletionItemKind.Issue],
        [types.CompletionItemKind.User, languages.CompletionItemKind.User]
    ]);

    function from(kind: types.CompletionItemKind): languages.CompletionItemKind {
        return _from.get(kind) ?? languages.CompletionItemKind.Property;
    }

    const _to = new Map<languages.CompletionItemKind, types.CompletionItemKind>([
        [languages.CompletionItemKind.Method, types.CompletionItemKind.Method],
        [languages.CompletionItemKind.Function, types.CompletionItemKind.Function],
        [languages.CompletionItemKind.Constructor, types.CompletionItemKind.Constructor],
        [languages.CompletionItemKind.Field, types.CompletionItemKind.Field],
        [languages.CompletionItemKind.Variable, types.CompletionItemKind.Variable],
        [languages.CompletionItemKind.Class, types.CompletionItemKind.Class],
        [languages.CompletionItemKind.Interface, types.CompletionItemKind.Interface],
        [languages.CompletionItemKind.Struct, types.CompletionItemKind.Struct],
        [languages.CompletionItemKind.Module, types.CompletionItemKind.Module],
        [languages.CompletionItemKind.Property, types.CompletionItemKind.Property],
        [languages.CompletionItemKind.Unit, types.CompletionItemKind.Unit],
        [languages.CompletionItemKind.Value, types.CompletionItemKind.Value],
        [languages.CompletionItemKind.Constant, types.CompletionItemKind.Constant],
        [languages.CompletionItemKind.Enum, types.CompletionItemKind.Enum],
        [languages.CompletionItemKind.EnumMember, types.CompletionItemKind.EnumMember],
        [languages.CompletionItemKind.Keyword, types.CompletionItemKind.Keyword],
        [languages.CompletionItemKind.Snippet, types.CompletionItemKind.Snippet],
        [languages.CompletionItemKind.Text, types.CompletionItemKind.Text],
        [languages.CompletionItemKind.Color, types.CompletionItemKind.Color],
        [languages.CompletionItemKind.File, types.CompletionItemKind.File],
        [languages.CompletionItemKind.Reference, types.CompletionItemKind.Reference],
        [languages.CompletionItemKind.Folder, types.CompletionItemKind.Folder],
        [languages.CompletionItemKind.Event, types.CompletionItemKind.Event],
        [languages.CompletionItemKind.Operator, types.CompletionItemKind.Operator],
        [languages.CompletionItemKind.TypeParameter, types.CompletionItemKind.TypeParameter],
        [languages.CompletionItemKind.User, types.CompletionItemKind.User],
        [languages.CompletionItemKind.Issue, types.CompletionItemKind.Issue]
    ]);

    function to(kind: languages.CompletionItemKind): types.CompletionItemKind {
        return _to.get(kind) ?? types.CompletionItemKind.Property;
    }
    return { from, to };
})();

export const CompletionItem = {
    to(this: void, suggestion: languages.CompletionItem, converter?: ICommandsConverter): types.CompletionItem {
        const result = new types.CompletionItem(suggestion.label);
        result.insertText = suggestion.insertText;
        result.kind = CompletionItemKind.to(suggestion.kind);
        result.tags = suggestion.tags?.map(CompletionItemTag.to);
        result.detail = suggestion.detail;
        result.documentation = htmlContent.isMarkdownString(suggestion.documentation)
            ? MarkdownString.to(suggestion.documentation)
            : suggestion.documentation;
        result.sortText = suggestion.sortText;
        result.filterText = suggestion.filterText;
        result.preselect = suggestion.preselect;
        result.commitCharacters = suggestion.commitCharacters;

        // range
        if (editorRange.Range.isIRange(suggestion.range)) {
            result.range = Range.to(suggestion.range);
        } else if (typeof suggestion.range === 'object') {
            result.range = {
                inserting: Range.to(suggestion.range.insert),
                replacing: Range.to(suggestion.range.replace)
            };
        }

        result.keepWhitespace =
            typeof suggestion.insertTextRules === 'undefined'
                ? false
                : Boolean(suggestion.insertTextRules & languages.CompletionItemInsertTextRule.KeepWhitespace);
        // 'insertText'-logic
        if (
            typeof suggestion.insertTextRules !== 'undefined' &&
            suggestion.insertTextRules & languages.CompletionItemInsertTextRule.InsertAsSnippet
        ) {
            result.insertText = new types.SnippetString(suggestion.insertText);
        } else {
            result.insertText = suggestion.insertText;
            result.textEdit =
                result.range instanceof types.Range ? new types.TextEdit(result.range, result.insertText) : undefined;
        }
        if (suggestion.additionalTextEdits && suggestion.additionalTextEdits.length > 0) {
            result.additionalTextEdits = suggestion.additionalTextEdits.map((e) =>
                TextEdit.to(e as languages.TextEdit)
            );
        }
        result.command = converter && suggestion.command ? converter.fromInternal(suggestion.command) : undefined;

        return result;
    }
};

export const ParameterInformation = {
    from(this: void, info: types.ParameterInformation): languages.ParameterInformation {
        if (typeof info.label !== 'string' && !Array.isArray(info.label)) {
            throw new TypeError('Invalid label');
        }

        return { label: info.label, documentation: MarkdownString.fromStrict(info.documentation) };
    },
    to(this: void, info: languages.ParameterInformation): types.ParameterInformation {
        return {
            label: info.label,
            documentation: htmlContent.isMarkdownString(info.documentation)
                ? MarkdownString.to(info.documentation)
                : info.documentation
        };
    }
};

export const SignatureInformation = {
    from(this: void, info: types.SignatureInformation): languages.SignatureInformation {
        return {
            label: info.label,
            documentation: MarkdownString.fromStrict(info.documentation),
            parameters: Array.isArray(info.parameters) ? info.parameters.map(ParameterInformation.from) : [],
            activeParameter: info.activeParameter
        };
    },

    to(this: void, info: languages.SignatureInformation): types.SignatureInformation {
        return {
            label: info.label,
            documentation: htmlContent.isMarkdownString(info.documentation)
                ? MarkdownString.to(info.documentation)
                : info.documentation,
            parameters: Array.isArray(info.parameters) ? info.parameters.map(ParameterInformation.to) : [],
            activeParameter: info.activeParameter
        };
    }
};

export const SignatureHelp = {
    from(this: void, help: types.SignatureHelp): languages.SignatureHelp {
        return {
            activeSignature: help.activeSignature,
            activeParameter: help.activeParameter,
            signatures: Array.isArray(help.signatures) ? help.signatures.map(SignatureInformation.from) : []
        };
    },

    to(this: void, help: languages.SignatureHelp): types.SignatureHelp {
        return {
            activeSignature: help.activeSignature,
            activeParameter: help.activeParameter,
            signatures: Array.isArray(help.signatures) ? help.signatures.map(SignatureInformation.to) : []
        };
    }
};

export const InlayHint = {
    to(this: void, converter: ICommandsConverter, hint: languages.InlayHint): vscode.InlayHint {
        const res = new types.InlayHint(
            Position.to(hint.position),
            typeof hint.label === 'string'
                ? hint.label
                : hint.label.map(InlayHintLabelPart.to.bind(undefined, converter)),
            hint.kind && InlayHintKind.to(hint.kind)
        );
        res.textEdits = hint.textEdits && hint.textEdits.map(TextEdit.to);
        res.tooltip = htmlContent.isMarkdownString(hint.tooltip) ? MarkdownString.to(hint.tooltip) : hint.tooltip;
        res.paddingLeft = hint.paddingLeft;
        res.paddingRight = hint.paddingRight;
        return res;
    }
};

export const InlayHintLabelPart = {
    to(this: void, converter: ICommandsConverter, part: languages.InlayHintLabelPart): types.InlayHintLabelPart {
        const result = new types.InlayHintLabelPart(part.label);
        result.tooltip = htmlContent.isMarkdownString(part.tooltip) ? MarkdownString.to(part.tooltip) : part.tooltip;
        if (languages.Command.is(part.command)) {
            result.command = converter.fromInternal(part.command);
        }
        if (part.location) {
            result.location = location.to(part.location);
        }
        return result;
    }
};

export const InlayHintKind = {
    from(this: void, kind: vscode.InlayHintKind): languages.InlayHintKind {
        return kind;
    },
    to(this: void, kind: languages.InlayHintKind): vscode.InlayHintKind {
        return kind;
    }
};

export const DocumentLink = {
    from(this: void, link: vscode.DocumentLink): languages.ILink {
        return { range: Range.from(link.range), url: link.target, tooltip: link.tooltip };
    },

    to(this: void, link: languages.ILink): vscode.DocumentLink {
        let target: URI | undefined = undefined;
        if (link.url) {
            try {
                target = typeof link.url === 'string' ? URI.parse(link.url, true) : URI.revive(link.url);
            } catch {
                // ignore
            }
        }
        const result = new types.DocumentLink(Range.to(link.range), target);
        result.tooltip = link.tooltip;
        return result;
    }
};

export const ColorPresentation = {
    to(this: void, colorPresentation: languages.IColorPresentation): types.ColorPresentation {
        const cp = new types.ColorPresentation(colorPresentation.label);
        if (colorPresentation.textEdit) {
            cp.textEdit = TextEdit.to(colorPresentation.textEdit);
        }
        if (colorPresentation.additionalTextEdits) {
            cp.additionalTextEdits = colorPresentation.additionalTextEdits.map((value) => TextEdit.to(value));
        }
        return cp;
    },

    from(this: void, colorPresentation: vscode.ColorPresentation): languages.IColorPresentation {
        return {
            label: colorPresentation.label,
            textEdit: colorPresentation.textEdit ? TextEdit.from(colorPresentation.textEdit) : undefined,
            additionalTextEdits: colorPresentation.additionalTextEdits
                ? colorPresentation.additionalTextEdits.map((value) => TextEdit.from(value))
                : undefined
        };
    }
};

export const Color = {
    to(this: void, c: [number, number, number, number]): types.Color {
        return new types.Color(c[0], c[1], c[2], c[3]);
    },
    from(this: void, color: types.Color): [number, number, number, number] {
        return [color.red, color.green, color.blue, color.alpha];
    }
};

export const SelectionRange = {
    from(this: void, obj: vscode.SelectionRange): languages.SelectionRange {
        return { range: Range.from(obj.range) };
    },

    to(this: void, obj: languages.SelectionRange): vscode.SelectionRange {
        return new types.SelectionRange(Range.to(obj.range));
    }
};

export const TextDocumentSaveReason = {
    to(this: void, reason: SaveReason): vscode.TextDocumentSaveReason {
        switch (reason) {
            case SaveReason.AUTO:
                return types.TextDocumentSaveReason.AfterDelay;
            case SaveReason.EXPLICIT:
                return types.TextDocumentSaveReason.Manual;
            case SaveReason.FOCUS_CHANGE:
            case SaveReason.WINDOW_CHANGE:
                return types.TextDocumentSaveReason.FocusOut;
        }
    }
};

export const WorkbenchMode = {
    to(this: void, mode: InternalWorkbenchMode): vscode.WorkbenchMode {
        switch (mode) {
            case InternalWorkbenchMode.Agents:
                return types.WorkbenchMode.Agents;
            case InternalWorkbenchMode.Editor:
            default:
                return types.WorkbenchMode.Editor;
        }
    }
};

export const TextEditorLineNumbersStyle = {
    from(this: void, style: types.TextEditorLineNumbersStyle): RenderLineNumbersType {
        switch (style) {
            case types.TextEditorLineNumbersStyle.Off:
                return RenderLineNumbersType.Off;
            case types.TextEditorLineNumbersStyle.Relative:
                return RenderLineNumbersType.Relative;
            case types.TextEditorLineNumbersStyle.Interval:
                return RenderLineNumbersType.Interval;
            case types.TextEditorLineNumbersStyle.On:
            default:
                return RenderLineNumbersType.On;
        }
    },
    to(this: void, style: RenderLineNumbersType): vscode.TextEditorLineNumbersStyle {
        switch (style) {
            case RenderLineNumbersType.Off:
                return types.TextEditorLineNumbersStyle.Off;
            case RenderLineNumbersType.Relative:
                return types.TextEditorLineNumbersStyle.Relative;
            case RenderLineNumbersType.Interval:
                return types.TextEditorLineNumbersStyle.Interval;
            case RenderLineNumbersType.On:
            default:
                return types.TextEditorLineNumbersStyle.On;
        }
    }
};

export const EndOfLine = {
    from(this: void, eol: types.EndOfLine): EndOfLineSequence | undefined {
        if (eol === types.EndOfLine.CRLF) {
            return EndOfLineSequence.CRLF;
        } else if (eol === types.EndOfLine.LF) {
            return EndOfLineSequence.LF;
        }
        return undefined;
    },

    to(this: void, eol: EndOfLineSequence): vscode.EndOfLine | undefined {
        if (eol === EndOfLineSequence.CRLF) {
            return types.EndOfLine.CRLF;
        } else if (eol === EndOfLineSequence.LF) {
            return types.EndOfLine.LF;
        }
        return undefined;
    }
};

export const ProgressLocation = {
    from(this: void, loc: types.ProgressLocation | { viewId: string }): MainProgressLocation | string {
        if (typeof loc === 'object') {
            return loc.viewId;
        }

        switch (loc) {
            case types.ProgressLocation.SourceControl:
                return MainProgressLocation.Scm;
            case types.ProgressLocation.Window:
                return MainProgressLocation.Window;
            case types.ProgressLocation.Notification:
                return MainProgressLocation.Notification;
            default:
                throw new Error(`Unknown 'ProgressLocation'`);
        }
    }
};

export const FoldingRange = {
    from(this: void, r: vscode.FoldingRange): languages.FoldingRange {
        const range: languages.FoldingRange = { start: r.start + 1, end: r.end + 1 };
        if (r.kind) {
            range.kind = FoldingRangeKind.from(r.kind);
        }
        return range;
    },
    to(this: void, r: languages.FoldingRange): vscode.FoldingRange {
        const range: vscode.FoldingRange = { start: r.start - 1, end: r.end - 1 };
        if (r.kind) {
            range.kind = FoldingRangeKind.to(r.kind);
        }
        return range;
    }
};

export const FoldingRangeKind = {
    from(this: void, kind: types.FoldingRangeKind | undefined): languages.FoldingRangeKind | undefined {
        if (kind) {
            switch (kind) {
                case types.FoldingRangeKind.Comment:
                    return languages.FoldingRangeKind.Comment;
                case types.FoldingRangeKind.Imports:
                    return languages.FoldingRangeKind.Imports;
                case types.FoldingRangeKind.Region:
                    return languages.FoldingRangeKind.Region;
            }
        }
        return undefined;
    },
    to(this: void, kind: languages.FoldingRangeKind | undefined): vscode.FoldingRangeKind | undefined {
        if (kind) {
            switch (kind.value) {
                case languages.FoldingRangeKind.Comment.value:
                    return types.FoldingRangeKind.Comment;
                case languages.FoldingRangeKind.Imports.value:
                    return types.FoldingRangeKind.Imports;
                case languages.FoldingRangeKind.Region.value:
                    return types.FoldingRangeKind.Region;
            }
        }
        return undefined;
    }
};

export interface TextEditorOpenOptions extends vscode.TextDocumentShowOptions {
    background?: boolean;
    override?: boolean;
}

export const TextEditorOpenOptions = {
    from(this: void, options?: TextEditorOpenOptions): ITextEditorOptions | undefined {
        if (options) {
            return {
                pinned: typeof options.preview === 'boolean' ? !options.preview : undefined,
                inactive: options.background,
                preserveFocus: options.preserveFocus,
                selection: typeof options.selection === 'object' ? Range.from(options.selection) : undefined,
                override: typeof options.override === 'boolean' ? DEFAULT_EDITOR_ASSOCIATION.id : undefined
            };
        }

        return undefined;
    }
};

export const GlobPattern = (() => {
    function from(pattern: vscode.GlobPattern): string | extHostProtocol.IRelativePatternDto;
    function from(pattern: undefined): undefined;
    function from(pattern: null): null;
    function from(
        pattern: vscode.GlobPattern | undefined | null
    ): string | extHostProtocol.IRelativePatternDto | undefined | null;
    function from(
        pattern: vscode.GlobPattern | undefined | null
    ): string | extHostProtocol.IRelativePatternDto | undefined | null {
        if (pattern instanceof types.RelativePattern) {
            return pattern.toJSON();
        }

        if (typeof pattern === 'string') {
            return pattern;
        }

        // This is slightly bogus because we declare this method to accept
        // `vscode.GlobPattern` which can be `vscode.RelativePattern` class,
        // but given we cannot enforce classes from our vscode.d.ts, we have
        // to probe for objects too
        // Refs: https://github.com/microsoft/vscode/issues/140771
        if (isRelativePatternShape(pattern) || isLegacyRelativePatternShape(pattern)) {
            return new types.RelativePattern(pattern.baseUri ?? pattern.base, pattern.pattern).toJSON();
        }

        return pattern; // preserve `undefined` and `null`
    }

    function isRelativePatternShape(obj: unknown): obj is { base: string; baseUri: URI; pattern: string } {
        const rp = obj as { base: string; baseUri: URI; pattern: string } | undefined | null;
        if (!rp) {
            return false;
        }

        return URI.isUri(rp.baseUri) && typeof rp.pattern === 'string';
    }

    function isLegacyRelativePatternShape(obj: unknown): obj is { base: string; pattern: string } {
        // Before 1.64.x, `RelativePattern` did not have any `baseUri: Uri`
        // property. To preserve backwards compatibility with older extensions
        // we allow this old format when creating the `vscode.RelativePattern`.

        const rp = obj as { base: string; pattern: string } | undefined | null;
        if (!rp) {
            return false;
        }

        return typeof rp.base === 'string' && typeof rp.pattern === 'string';
    }

    function to(pattern: string | extHostProtocol.IRelativePatternDto): vscode.GlobPattern {
        if (typeof pattern === 'string') {
            return pattern;
        }

        return new types.RelativePattern(URI.revive(pattern.baseUri), pattern.pattern);
    }
    return { from, to };
})();

export const LanguageSelector = (() => {
    function from(selector: undefined): undefined;
    function from(selector: vscode.DocumentSelector): languageSelector.LanguageSelector;
    function from(selector: vscode.DocumentSelector | undefined): languageSelector.LanguageSelector | undefined;
    function from(selector: vscode.DocumentSelector | undefined): languageSelector.LanguageSelector | undefined {
        if (!selector) {
            return undefined;
        } else if (Array.isArray(selector)) {
            return <languageSelector.LanguageSelector>selector.map(from);
        } else if (typeof selector === 'string') {
            return selector;
        } else {
            const filter = selector as vscode.DocumentFilter; // TODO: microsoft/TypeScript#42768
            return {
                language: filter.language,
                scheme: filter.scheme,
                pattern: GlobPattern.from(filter.pattern) ?? undefined,
                exclusive: filter.exclusive,
                notebookType: filter.notebookType
            };
        }
    }
    return { from };
})();

export const NotebookRange = {
    from(this: void, range: vscode.NotebookRange): ICellRange {
        return { start: range.start, end: range.end };
    },

    to(this: void, range: ICellRange): types.NotebookRange {
        return new types.NotebookRange(range.start, range.end);
    }
};

export const NotebookCellExecutionSummary = {
    to(this: void, data: notebooks.NotebookCellInternalMetadata): vscode.NotebookCellExecutionSummary {
        return {
            timing:
                typeof data.runStartTime === 'number' && typeof data.runEndTime === 'number'
                    ? { startTime: data.runStartTime, endTime: data.runEndTime }
                    : undefined,
            executionOrder: data.executionOrder,
            success: data.lastRunSuccess
        };
    },

    from(this: void, data: vscode.NotebookCellExecutionSummary): Partial<notebooks.NotebookCellInternalMetadata> {
        return {
            lastRunSuccess: data.success,
            runStartTime: data.timing?.startTime,
            runEndTime: data.timing?.endTime,
            executionOrder: data.executionOrder
        };
    }
};

export const NotebookCellKind = {
    from(this: void, data: types.NotebookCellKind): notebooks.CellKind {
        switch (data) {
            case types.NotebookCellKind.Markup:
                return notebooks.CellKind.Markup;
            case types.NotebookCellKind.Code:
            default:
                return notebooks.CellKind.Code;
        }
    },

    to(this: void, data: notebooks.CellKind): vscode.NotebookCellKind {
        switch (data) {
            case notebooks.CellKind.Markup:
                return types.NotebookCellKind.Markup;
            case notebooks.CellKind.Code:
            default:
                return types.NotebookCellKind.Code;
        }
    }
};

export const NotebookData = {
    from(this: void, data: vscode.NotebookData): extHostProtocol.NotebookDataDto {
        const res: extHostProtocol.NotebookDataDto = {
            metadata: data.metadata ?? (Object.create(null) as Record<string, unknown>),
            cells: []
        };
        for (const cell of data.cells) {
            types.NotebookCellData.validate(cell);
            res.cells.push(NotebookCellData.from(cell));
        }
        return res;
    },

    to(this: void, data: extHostProtocol.NotebookDataDto): vscode.NotebookData {
        const res = new types.NotebookData(data.cells.map(NotebookCellData.to));
        if (!isEmptyObject(data.metadata)) {
            res.metadata = data.metadata;
        }
        return res;
    }
};

export const NotebookCellData = {
    from(this: void, data: vscode.NotebookCellData): extHostProtocol.NotebookCellDataDto {
        return {
            cellKind: NotebookCellKind.from(data.kind),
            language: data.languageId,
            mime: data.mime,
            source: data.value,
            metadata: data.metadata,
            internalMetadata: NotebookCellExecutionSummary.from(data.executionSummary ?? {}),
            outputs: data.outputs ? data.outputs.map(NotebookCellOutput.from) : []
        };
    },

    to(this: void, data: extHostProtocol.NotebookCellDataDto): vscode.NotebookCellData {
        return new types.NotebookCellData(
            NotebookCellKind.to(data.cellKind),
            data.source,
            data.language,
            data.mime,
            data.outputs ? data.outputs.map(NotebookCellOutput.to) : undefined,
            data.metadata,
            data.internalMetadata ? NotebookCellExecutionSummary.to(data.internalMetadata) : undefined
        );
    }
};

export const NotebookCellOutputItem = {
    from(this: void, item: types.NotebookCellOutputItem): extHostProtocol.NotebookOutputItemDto {
        return { mime: item.mime, valueBytes: VSBuffer.wrap(item.data) };
    },

    to(this: void, item: extHostProtocol.NotebookOutputItemDto): types.NotebookCellOutputItem {
        return new types.NotebookCellOutputItem(item.valueBytes.buffer, item.mime);
    }
};

export const NotebookCellOutput = {
    from(this: void, output: vscode.NotebookCellOutput): extHostProtocol.NotebookOutputDto {
        return { outputId: output.id, items: output.items.map(NotebookCellOutputItem.from), metadata: output.metadata };
    },

    to(this: void, output: extHostProtocol.NotebookOutputDto): vscode.NotebookCellOutput {
        const items = output.items.map(NotebookCellOutputItem.to);
        return new types.NotebookCellOutput(items, output.outputId, output.metadata);
    }
};

export const NotebookExclusiveDocumentPattern = (() => {
    function from(pattern: { include: vscode.GlobPattern | undefined; exclude: vscode.GlobPattern | undefined }): {
        include: string | extHostProtocol.IRelativePatternDto | undefined;
        exclude: string | extHostProtocol.IRelativePatternDto | undefined;
    };
    function from(pattern: vscode.GlobPattern): string | extHostProtocol.IRelativePatternDto;
    function from(pattern: undefined): undefined;
    function from(
        pattern:
            | { include: vscode.GlobPattern | undefined | null; exclude: vscode.GlobPattern | undefined }
            | vscode.GlobPattern
            | undefined
    ):
        | string
        | extHostProtocol.IRelativePatternDto
        | {
              include: string | extHostProtocol.IRelativePatternDto | undefined;
              exclude: string | extHostProtocol.IRelativePatternDto | undefined;
          }
        | undefined;
    function from(
        pattern:
            | { include: vscode.GlobPattern | undefined | null; exclude: vscode.GlobPattern | undefined }
            | vscode.GlobPattern
            | undefined
    ):
        | string
        | extHostProtocol.IRelativePatternDto
        | {
              include: string | extHostProtocol.IRelativePatternDto | undefined;
              exclude: string | extHostProtocol.IRelativePatternDto | undefined;
          }
        | undefined {
        if (isExclusivePattern(pattern)) {
            return {
                include: GlobPattern.from(pattern.include) ?? undefined,
                exclude: GlobPattern.from(pattern.exclude) ?? undefined
            };
        }

        return GlobPattern.from(pattern) ?? undefined;
    }

    function to(
        pattern:
            | string
            | extHostProtocol.IRelativePatternDto
            | {
                  include: string | extHostProtocol.IRelativePatternDto;
                  exclude: string | extHostProtocol.IRelativePatternDto;
              }
    ): { include: vscode.GlobPattern; exclude: vscode.GlobPattern } | vscode.GlobPattern {
        if (isExclusivePattern(pattern)) {
            return { include: GlobPattern.to(pattern.include), exclude: GlobPattern.to(pattern.exclude) };
        }

        return GlobPattern.to(pattern);
    }

    function isExclusivePattern<T>(obj: unknown): obj is { include?: T; exclude?: T } {
        const ep = obj as { include?: T; exclude?: T } | undefined | null;
        if (!ep) {
            return false;
        }
        return !isUndefinedOrNull(ep.include) && !isUndefinedOrNull(ep.exclude);
    }
    return { from, to };
})();

export const NotebookStatusBarItem = {
    from(
        this: void,
        item: vscode.NotebookCellStatusBarItem,
        commandsConverter: ICommandsConverter,
        disposables: DisposableStore
    ): notebooks.INotebookCellStatusBarItem {
        const command = typeof item.command === 'string' ? { title: '', command: item.command } : item.command;
        const alignment: types.NotebookCellStatusBarAlignment = item.alignment;
        return {
            alignment:
                alignment === types.NotebookCellStatusBarAlignment.Left
                    ? notebooks.CellStatusbarAlignment.Left
                    : notebooks.CellStatusbarAlignment.Right,
            command: commandsConverter.toInternal(command, disposables), // TODO@roblou
            text: item.text,
            tooltip: item.tooltip,
            accessibilityInformation: item.accessibilityInformation,
            priority: item.priority
        };
    }
};

export const NotebookKernelSourceAction = {
    from(
        this: void,
        item: vscode.NotebookKernelSourceAction,
        commandsConverter: ICommandsConverter,
        disposables: DisposableStore
    ): notebooks.INotebookKernelSourceAction {
        const command = typeof item.command === 'string' ? { title: '', command: item.command } : item.command;

        return {
            command: commandsConverter.toInternal(command, disposables),
            label: item.label,
            description: item.description,
            detail: item.detail,
            documentation: item.documentation
        };
    }
};

export const NotebookDocumentContentOptions = {
    from(this: void, options: vscode.NotebookDocumentContentOptions | undefined): notebooks.TransientOptions {
        return {
            transientOutputs: options?.transientOutputs ?? false,
            transientCellMetadata: options?.transientCellMetadata ?? {},
            transientDocumentMetadata: options?.transientDocumentMetadata ?? {},
            cellContentMetadata: options?.cellContentMetadata ?? {}
        };
    }
};

export const NotebookRendererScript = {
    from(this: void, preload: vscode.NotebookRendererScript): { uri: UriComponents; provides: readonly string[] } {
        return { uri: preload.uri, provides: preload.provides };
    },

    to(this: void, preload: { uri: UriComponents; provides: readonly string[] }): vscode.NotebookRendererScript {
        return new types.NotebookRendererScript(URI.revive(preload.uri), preload.provides);
    }
};

export const TestMessage = {
    from(this: void, message: vscode.TestMessage): ITestErrorMessage.Serialized {
        return {
            message: MarkdownString.fromStrict(message.message) || '',
            type: TestMessageType.Error,
            expected: message.expectedOutput,
            actual: message.actualOutput,
            contextValue: message.contextValue,
            location: message.location && { range: Range.from(message.location.range), uri: message.location.uri },
            stackTrace: message.stackTrace?.map((s) => ({
                label: s.label,
                position: s.position && Position.from(s.position),
                uri: s.uri && URI.revive(s.uri).toJSON()
            }))
        };
    },

    to(this: void, item: ITestErrorMessage.Serialized): vscode.TestMessage {
        const message = new types.TestMessage(
            typeof item.message === 'string' ? item.message : MarkdownString.to(item.message)
        );
        message.actualOutput = item.actual;
        message.expectedOutput = item.expected;
        message.contextValue = item.contextValue;
        message.location = item.location ? location.to(item.location) : undefined;
        return message;
    }
};

export const TestRunProfile = {
    from(this: void, item: types.TestRunProfileBase): ITestRunProfileReference {
        return {
            controllerId: item.controllerId,
            profileId: item.profileId,
            group: TestRunProfileKind.from(item.kind)
        };
    }
};

export const TestRunProfileKind = (() => {
    const profileGroupToBitset: { [K in vscode.TestRunProfileKind]: TestRunProfileBitset } = {
        [types.TestRunProfileKind.Coverage]: TestRunProfileBitset.Coverage,
        [types.TestRunProfileKind.Debug]: TestRunProfileBitset.Debug,
        [types.TestRunProfileKind.Run]: TestRunProfileBitset.Run
    };

    function from(kind: types.TestRunProfileKind): TestRunProfileBitset {
        return Object.hasOwn(profileGroupToBitset, kind) ? profileGroupToBitset[kind] : TestRunProfileBitset.Run;
    }
    return { from };
})();

export const TestItem = {
    from(this: void, item: vscode.TestItem): ITestItem {
        const ctrlId = getPrivateApiFor(item).controllerId;
        return {
            extId: TestId.fromExtHostTestItem(item, ctrlId).toString(),
            label: item.label,
            uri: URI.revive(item.uri),
            busy: item.busy,
            tags: item.tags.map((t) => TestTag.namespace(ctrlId, t.id)),
            range: editorRange.Range.lift(Range.from(item.range)),
            description: item.description || null,
            sortText: item.sortText || null,
            error: item.error ? MarkdownString.fromStrict(item.error) || null : null
        };
    },

    toPlain(this: void, item: ITestItem.Serialized): vscode.TestItem {
        return {
            parent: undefined,
            error: undefined,
            id: TestId.fromString(item.extId).localId,
            label: item.label,
            uri: URI.revive(item.uri),
            tags: (item.tags || []).map((t) => {
                const { tagId } = TestTag.denamespace(t);
                return new types.TestTag(tagId);
            }),
            children: {
                add: () => {},
                delete: () => {},
                forEach: () => {},
                *[Symbol.iterator]() {},
                get: () => undefined,
                replace: () => {},
                size: 0
            },
            range: Range.to(item.range || undefined),
            canResolveChildren: false,
            busy: item.busy,
            description: item.description || undefined,
            sortText: item.sortText || undefined
        };
    }
};

export const TestTag = {
    namespace: namespaceTestTag,
    denamespace: denamespaceTestTag,
    from(this: void, tag: vscode.TestTag): ITestTag {
        return { id: tag.id };
    },

    to(this: void, tag: ITestTag): vscode.TestTag {
        return new types.TestTag(tag.id);
    }
};

export const TestResults = (() => {
    const convertTestResultItem = (
        node: IPrefixTreeNode<TestResultItem.Serialized>,
        parent?: vscode.TestResultSnapshot
    ): vscode.TestResultSnapshot | undefined => {
        const item = node.value;
        if (!item) {
            return undefined; // should be unreachable
        }

        const snapshot: vscode.TestResultSnapshot = {
            ...TestItem.toPlain(item.item),
            parent,
            taskStates: item.tasks.map((t) => {
                const state: number = t.state;
                return {
                    state,
                    duration: t.duration,
                    messages: t.messages
                        .filter((m): m is ITestErrorMessage.Serialized => m.type === TestMessageType.Error)
                        .map(TestMessage.to)
                };
            }),
            children: []
        };

        if (node.children) {
            for (const child of node.children.values()) {
                const c = convertTestResultItem(child, snapshot);
                if (c) {
                    snapshot.children.push(c);
                }
            }
        }

        return snapshot;
    };

    function to(serialized: ISerializedTestResults): vscode.TestRunResult {
        const tree = new WellDefinedPrefixTree<TestResultItem.Serialized>();
        for (const item of serialized.items) {
            tree.insert(TestId.fromString(item.item.extId).path, item);
        }

        // Get the first node with a value in each subtree of IDs.
        const queue = [tree.nodes];
        const roots: IPrefixTreeNode<TestResultItem.Serialized>[] = [];
        while (queue.length) {
            for (const node of queue.pop()!) {
                if (node.value) {
                    roots.push(node);
                } else if (node.children) {
                    queue.push(node.children.values());
                }
            }
        }

        return {
            completedAt: serialized.completedAt,
            results: roots.map((r) => convertTestResultItem(r)).filter(isDefined)
        };
    }
    return { to };
})();

export const TestCoverage = (() => {
    function fromCoverageCount(count: vscode.TestCoverageCount): ICoverageCount {
        return { covered: count.covered, total: count.total };
    }

    function fromLocation(location: vscode.Range | vscode.Position) {
        return 'line' in location ? Position.from(location) : Range.from(location);
    }

    function toLocation(location: IPosition | editorRange.IRange): types.Position | types.Range;
    function toLocation(location: IPosition | editorRange.IRange | undefined): types.Position | types.Range | undefined;
    function toLocation(
        location: IPosition | editorRange.IRange | undefined
    ): types.Position | types.Range | undefined {
        if (!location) {
            return undefined;
        }
        return 'endLineNumber' in location ? Range.to(location) : Position.to(location);
    }

    function to(serialized: CoverageDetails.Serialized): vscode.FileCoverageDetail {
        if (serialized.type === DetailType.Statement) {
            const branches: vscode.BranchCoverage[] = [];
            if (serialized.branches) {
                for (const branch of serialized.branches) {
                    branches.push({
                        executed: branch.count,
                        location: toLocation(branch.location),
                        label: branch.label
                    });
                }
            }
            return new types.StatementCoverage(
                serialized.count,
                toLocation(serialized.location),
                serialized.branches?.map((b) => new types.BranchCoverage(b.count, toLocation(b.location)!, b.label))
            );
        } else {
            return new types.DeclarationCoverage(serialized.name, serialized.count, toLocation(serialized.location));
        }
    }

    function fromDetails(coverage: vscode.FileCoverageDetail): CoverageDetails.Serialized {
        if (typeof coverage.executed === 'number' && coverage.executed < 0) {
            throw new Error(`Invalid coverage count ${coverage.executed}`);
        }

        if ('branches' in coverage) {
            return {
                count: coverage.executed,
                location: fromLocation(coverage.location),
                type: DetailType.Statement,
                branches: coverage.branches.length
                    ? coverage.branches.map((b) => ({
                          count: b.executed,
                          location: b.location && fromLocation(b.location),
                          label: b.label
                      }))
                    : undefined
            };
        } else {
            return {
                type: DetailType.Declaration,
                name: coverage.name,
                count: coverage.executed,
                location: fromLocation(coverage.location)
            };
        }
    }

    function fromFile(controllerId: string, id: string, coverage: vscode.FileCoverage): IFileCoverage.Serialized {
        types.validateTestCoverageCount(coverage.statementCoverage);
        types.validateTestCoverageCount(coverage.branchCoverage);
        types.validateTestCoverageCount(coverage.declarationCoverage);

        return {
            id,
            uri: coverage.uri,
            statement: fromCoverageCount(coverage.statementCoverage),
            branch: coverage.branchCoverage && fromCoverageCount(coverage.branchCoverage),
            declaration: coverage.declarationCoverage && fromCoverageCount(coverage.declarationCoverage),
            testIds:
                coverage instanceof types.FileCoverage && coverage.includesTests.length
                    ? coverage.includesTests.map((t) => TestId.fromExtHostTestItem(t, controllerId).toString())
                    : undefined
        };
    }
    return { to, fromDetails, fromFile };
})();

export const CodeActionTriggerKind = {
    to(this: void, value: languages.CodeActionTriggerType): types.CodeActionTriggerKind {
        switch (value) {
            case languages.CodeActionTriggerType.Invoke:
                return types.CodeActionTriggerKind.Invoke;

            case languages.CodeActionTriggerType.Auto:
                return types.CodeActionTriggerKind.Automatic;
        }
    }
};

export const TypeHierarchyItem = {
    to(this: void, item: extHostProtocol.ITypeHierarchyItemDto): types.TypeHierarchyItem {
        const result = new types.TypeHierarchyItem(
            SymbolKind.to(item.kind),
            item.name,
            item.detail || '',
            URI.revive(item.uri),
            Range.to(item.range),
            Range.to(item.selectionRange)
        );

        result._sessionId = item._sessionId;
        result._itemId = item._itemId;

        return result;
    },

    from(
        this: void,
        item: vscode.TypeHierarchyItem,
        sessionId?: string,
        itemId?: string
    ): extHostProtocol.ITypeHierarchyItemDto {
        sessionId = sessionId ?? (<types.TypeHierarchyItem>item)._sessionId;
        itemId = itemId ?? (<types.TypeHierarchyItem>item)._itemId;

        if (sessionId === undefined || itemId === undefined) {
            throw new Error('invalid item');
        }

        return {
            _sessionId: sessionId,
            _itemId: itemId,
            kind: SymbolKind.from(item.kind),
            name: item.name,
            detail: item.detail ?? '',
            uri: item.uri,
            range: Range.from(item.range),
            selectionRange: Range.from(item.selectionRange),
            tags: item.tags?.map(SymbolTag.from)
        };
    }
};

export const ViewBadge = {
    from(this: void, badge: vscode.ViewBadge | undefined): IViewBadge | undefined {
        if (!badge) {
            return undefined;
        }

        return { value: badge.value, tooltip: badge.tooltip };
    }
};

export const DataTransferItem = (() => {
    function to(
        mime: string,
        item: extHostProtocol.DataTransferItemDTO,
        resolveFileData: (id: string) => Promise<Uint8Array>
    ): types.DataTransferItem {
        const file = item.fileData;
        if (file) {
            return new types.InternalFileDataTransferItem(
                new types.DataTransferFile(
                    file.name,
                    URI.revive(file.uri),
                    file.id,
                    createSingleCallFunction(() => resolveFileData(file.id))
                )
            );
        }

        if (mime === Mimes.uriList && item.uriListData) {
            return new types.InternalDataTransferItem(reviveUriList(item.uriListData));
        }

        return new types.InternalDataTransferItem(item.asString);
    }

    async function from(
        mime: string,
        item: vscode.DataTransferItem | IDataTransferItem,
        id: string = generateUuid()
    ): Promise<extHostProtocol.DataTransferItemDTO> {
        const stringValue = await item.asString();

        if (mime === Mimes.uriList) {
            return { id, asString: stringValue, fileData: undefined, uriListData: serializeUriList(stringValue) };
        }

        const fileValue = item.asFile();
        return {
            id,
            asString: stringValue,
            fileData: fileValue
                ? {
                      name: fileValue.name,
                      uri: fileValue.uri,
                      id: (fileValue as types.DataTransferFile)._itemId ?? (fileValue as IDataTransferFile).id
                  }
                : undefined
        };
    }

    function serializeUriList(stringValue: string): ReadonlyArray<string | URI> {
        return UriList.split(stringValue).map((part) => {
            if (part.startsWith('#')) {
                return part;
            }

            try {
                return URI.parse(part);
            } catch {
                // noop
            }

            return part;
        });
    }

    function reviveUriList(parts: ReadonlyArray<string | UriComponents>): string {
        return UriList.create(
            parts.map((part) => {
                return typeof part === 'string' ? part : URI.revive(part);
            })
        );
    }
    return { to, from };
})();

export const DataTransfer = {
    toDataTransfer(
        this: void,
        value: extHostProtocol.DataTransferDTO,
        resolveFileData: (itemId: string) => Promise<Uint8Array>
    ): types.DataTransfer {
        const init = value.items.map(([type, item]) => {
            return [type, DataTransferItem.to(type, item, resolveFileData)] as const;
        });
        return new types.DataTransfer(init);
    },

    async from(this: void, dataTransfer: vscode.DataTransfer): Promise<extHostProtocol.DataTransferDTO> {
        const items = await Promise.all(
            Array.from(dataTransfer, async ([mime, value]) => {
                return [mime, await DataTransferItem.from(mime, value)] as const;
            })
        );

        return { items };
    },

    async fromList(
        this: void,
        dataTransfer: Iterable<readonly [string, IDataTransferItem]>
    ): Promise<extHostProtocol.DataTransferDTO> {
        const items = await Promise.all(
            Array.from(dataTransfer, async ([mime, value]) => {
                return [mime, await DataTransferItem.from(mime, value, value.id)] as const;
            })
        );

        return { items };
    }
};

export const ChatFollowup = {
    from(this: void, followup: vscode.ChatFollowup, request: IChatAgentRequest | undefined): IChatFollowup {
        return {
            kind: 'reply',
            agentId: followup.participant ?? request?.agentId ?? '',
            subCommand: followup.command ?? request?.command,
            message: followup.prompt,
            title: followup.label
        };
    },

    to(this: void, followup: IChatFollowup): vscode.ChatFollowup {
        return {
            prompt: followup.message,
            label: followup.title,
            participant: followup.agentId,
            command: followup.subCommand
        };
    }
};

export const LanguageModelChatMessageRole = {
    to(this: void, role: chatProvider.ChatMessageRole): vscode.LanguageModelChatMessageRole {
        switch (role) {
            case chatProvider.ChatMessageRole.System:
                return types.LanguageModelChatMessageRole.System;
            case chatProvider.ChatMessageRole.User:
                return types.LanguageModelChatMessageRole.User;
            case chatProvider.ChatMessageRole.Assistant:
                return types.LanguageModelChatMessageRole.Assistant;
        }
    },

    from(this: void, role: types.LanguageModelChatMessageRole): chatProvider.ChatMessageRole {
        switch (role) {
            case types.LanguageModelChatMessageRole.System:
                return chatProvider.ChatMessageRole.System;
            case types.LanguageModelChatMessageRole.User:
                return chatProvider.ChatMessageRole.User;
            case types.LanguageModelChatMessageRole.Assistant:
                return chatProvider.ChatMessageRole.Assistant;
            default:
                return chatProvider.ChatMessageRole.User;
        }
    }
};

export const LanguageModelChatMessage = {
    to(this: void, message: chatProvider.IChatMessage): vscode.LanguageModelChatMessage {
        const content = message.content
            .map((c) => {
                if (c.type === 'text') {
                    return new LanguageModelTextPart(c.value, c.audience);
                } else if (c.type === 'tool_result') {
                    const content: (LanguageModelTextPart | LanguageModelPromptTsxPart | LanguageModelDataPart)[] =
                        coalesce(
                            c.value.map((part) => {
                                if (part.type === 'text') {
                                    return new types.LanguageModelTextPart(part.value, part.audience);
                                } else if (part.type === 'data') {
                                    return new types.LanguageModelDataPart(part.data.buffer, part.mimeType);
                                } else if (part.type === 'prompt_tsx') {
                                    return new types.LanguageModelPromptTsxPart(part.value);
                                } else {
                                    return undefined; // Strip unknown parts
                                }
                            })
                        );
                    return new types.LanguageModelToolResultPart(c.toolCallId, content, c.isError);
                } else if (c.type === 'image_url') {
                    return new types.LanguageModelDataPart(c.value.data.buffer, c.value.mimeType);
                } else if (c.type === 'data') {
                    return new types.LanguageModelDataPart(c.data.buffer, c.mimeType);
                } else if (c.type === 'tool_use') {
                    return new types.LanguageModelToolCallPart(c.toolCallId, c.name, c.parameters as object);
                }

                return undefined;
            })
            .filter((c) => c !== undefined);

        const role = LanguageModelChatMessageRole.to(message.role);
        const result = new types.LanguageModelChatMessage(role, content, message.name);
        return result;
    },

    from(this: void, message: vscode.LanguageModelChatMessage): chatProvider.IChatMessage {
        const role = LanguageModelChatMessageRole.from(message.role);
        const name = message.name;

        let messageContent = message.content;
        if (typeof messageContent === 'string') {
            messageContent = [new types.LanguageModelTextPart(messageContent)];
        }

        const content = messageContent.map((c): chatProvider.IChatMessagePart => {
            if (c instanceof types.LanguageModelToolResultPart) {
                return {
                    type: 'tool_result',
                    toolCallId: c.callId,
                    value: coalesce(
                        c.content.map((part) => {
                            if (part instanceof types.LanguageModelTextPart) {
                                return {
                                    type: 'text',
                                    value: part.value,
                                    audience: part.audience
                                } satisfies IChatResponseTextPart;
                            } else if (part instanceof types.LanguageModelPromptTsxPart) {
                                return { type: 'prompt_tsx', value: part.value } satisfies IChatResponsePromptTsxPart;
                            } else if (part instanceof types.LanguageModelDataPart) {
                                return {
                                    type: 'data',
                                    mimeType: part.mimeType,
                                    data: VSBuffer.wrap(part.data),
                                    audience: part.audience
                                } satisfies IChatResponseDataPart;
                            } else {
                                // Strip unknown parts
                                return undefined;
                            }
                        })
                    ),
                    isError: c.isError
                };
            } else if (c instanceof types.LanguageModelDataPart) {
                if (isImageDataPart(c)) {
                    const value: chatProvider.IChatImageURLPart = {
                        mimeType: c.mimeType as chatProvider.ChatImageMimeType,
                        data: VSBuffer.wrap(c.data)
                    };

                    return { type: 'image_url', value: value };
                } else {
                    return {
                        type: 'data',
                        mimeType: c.mimeType,
                        data: VSBuffer.wrap(c.data),
                        audience: c.audience
                    } satisfies IChatMessageDataPart;
                }
            } else if (c instanceof types.LanguageModelToolCallPart) {
                return { type: 'tool_use', toolCallId: c.callId, name: c.name, parameters: c.input };
            } else if (c instanceof types.LanguageModelTextPart) {
                return { type: 'text', value: c.value };
            } else {
                if (typeof c !== 'string') {
                    throw new Error('Unexpected chat message content type');
                }

                return { type: 'text', value: c };
            }
        });

        return { role, name, content };
    }
};

export const LanguageModelChatMessage2 = {
    to(this: void, message: chatProvider.IChatMessage): vscode.LanguageModelChatMessage2 {
        const content = message.content.map((c) => {
            if (c.type === 'text') {
                return new LanguageModelTextPart(c.value, c.audience);
            } else if (c.type === 'tool_result') {
                const content: (LanguageModelTextPart | LanguageModelPromptTsxPart | LanguageModelDataPart)[] =
                    c.value.map((part) => {
                        if (part.type === 'text') {
                            return new types.LanguageModelTextPart(part.value, part.audience);
                        } else if (part.type === 'data') {
                            return new types.LanguageModelDataPart(part.data.buffer, part.mimeType);
                        } else {
                            return new types.LanguageModelPromptTsxPart(part.value);
                        }
                    });
                return new types.LanguageModelToolResultPart(c.toolCallId, content, c.isError);
            } else if (c.type === 'image_url') {
                return new types.LanguageModelDataPart(c.value.data.buffer, c.value.mimeType);
            } else if (c.type === 'data') {
                return new types.LanguageModelDataPart(c.data.buffer, c.mimeType);
            } else if (c.type === 'thinking') {
                return new types.LanguageModelThinkingPart(c.value, c.id, c.metadata);
            } else {
                return new types.LanguageModelToolCallPart(c.toolCallId, c.name, c.parameters as object);
            }
        });
        const role = LanguageModelChatMessageRole.to(message.role);
        const result = new types.LanguageModelChatMessage2(role, content, message.name);
        return result;
    },

    from(this: void, message: vscode.LanguageModelChatMessage2): chatProvider.IChatMessage {
        const role = LanguageModelChatMessageRole.from(message.role);
        const name = message.name;

        let messageContent = message.content;
        if (typeof messageContent === 'string') {
            messageContent = [new types.LanguageModelTextPart(messageContent)];
        }

        const content = messageContent.map((c): chatProvider.IChatMessagePart => {
            if (c instanceof types.LanguageModelToolResultPart) {
                return {
                    type: 'tool_result',
                    toolCallId: c.callId,
                    value: coalesce(
                        c.content.map((part) => {
                            if (part instanceof types.LanguageModelTextPart) {
                                return {
                                    type: 'text',
                                    value: part.value,
                                    audience: part.audience
                                } satisfies IChatResponseTextPart;
                            } else if (part instanceof types.LanguageModelPromptTsxPart) {
                                return { type: 'prompt_tsx', value: part.value } satisfies IChatResponsePromptTsxPart;
                            } else if (part instanceof types.LanguageModelDataPart) {
                                return {
                                    type: 'data',
                                    mimeType: part.mimeType,
                                    data: VSBuffer.wrap(part.data),
                                    audience: part.audience
                                } satisfies IChatResponseDataPart;
                            } else {
                                // Strip unknown parts
                                return undefined;
                            }
                        })
                    ),
                    isError: c.isError
                };
            } else if (c instanceof types.LanguageModelDataPart) {
                if (isImageDataPart(c)) {
                    const value: chatProvider.IChatImageURLPart = {
                        mimeType: c.mimeType as chatProvider.ChatImageMimeType,
                        data: VSBuffer.wrap(c.data)
                    };

                    return { type: 'image_url', value: value };
                } else {
                    return {
                        type: 'data',
                        mimeType: c.mimeType,
                        data: VSBuffer.wrap(c.data),
                        audience: c.audience
                    } satisfies IChatMessageDataPart;
                }
            } else if (c instanceof types.LanguageModelToolCallPart) {
                return { type: 'tool_use', toolCallId: c.callId, name: c.name, parameters: c.input };
            } else if (c instanceof types.LanguageModelTextPart) {
                return { type: 'text', value: c.value };
            } else if (c instanceof types.LanguageModelThinkingPart) {
                return { type: 'thinking', value: c.value, id: c.id, metadata: c.metadata };
            } else {
                if (typeof c !== 'string') {
                    throw new Error('Unexpected chat message content type llm 2');
                }

                return { type: 'text', value: c };
            }
        });

        return { role, name, content };
    }
};

function isImageDataPart(part: types.LanguageModelDataPart): boolean {
    const mime = typeof part.mimeType === 'string' ? part.mimeType.toLowerCase() : '';
    switch (mime) {
        case 'image/png':
        case 'image/jpeg':
        case 'image/jpg':
        case 'image/gif':
        case 'image/webp':
        case 'image/bmp':
            return true;
        default:
            return false;
    }
}

export const ChatResponseMarkdownPart = {
    from(this: void, part: vscode.ChatResponseMarkdownPart): Dto<IChatMarkdownContent> {
        return { kind: 'markdownContent', content: MarkdownString.from(part.value) };
    },
    to(this: void, part: Dto<IChatMarkdownContent>): vscode.ChatResponseMarkdownPart {
        return new types.ChatResponseMarkdownPart(MarkdownString.to(part.content));
    }
};

export const ChatResponseCodeblockUriPart = {
    from(this: void, part: vscode.ChatResponseCodeblockUriPart): Dto<IChatResponseCodeblockUriPart> {
        return { kind: 'codeblockUri', uri: part.value, isEdit: part.isEdit, undoStopId: part.undoStopId };
    },
    to(this: void, part: Dto<IChatResponseCodeblockUriPart>): vscode.ChatResponseCodeblockUriPart {
        return new types.ChatResponseCodeblockUriPart(URI.revive(part.uri), part.isEdit, part.undoStopId);
    }
};

export const ChatResponseMarkdownWithVulnerabilitiesPart = {
    from(
        this: void,
        part: vscode.ChatResponseMarkdownWithVulnerabilitiesPart
    ): Dto<IChatAgentMarkdownContentWithVulnerability> {
        return {
            kind: 'markdownVuln',
            content: MarkdownString.from(part.value),
            vulnerabilities: part.vulnerabilities
        };
    },
    to(
        this: void,
        part: Dto<IChatAgentMarkdownContentWithVulnerability>
    ): vscode.ChatResponseMarkdownWithVulnerabilitiesPart {
        return new types.ChatResponseMarkdownWithVulnerabilitiesPart(
            MarkdownString.to(part.content),
            part.vulnerabilities
        );
    }
};

export const ChatResponseConfirmationPart = {
    from(this: void, part: vscode.ChatResponseConfirmationPart): Dto<IChatConfirmation> {
        return {
            kind: 'confirmation',
            title: part.title,
            message: MarkdownString.from(part.message),
            data: part.data as unknown,
            buttons: part.buttons
        };
    }
};

export const ChatResponseQuestionCarouselPart = (() => {
    function questionTypeToString(type: types.ChatQuestionType): 'text' | 'singleSelect' | 'multiSelect' {
        switch (type) {
            case types.ChatQuestionType.Text:
                return 'text';
            case types.ChatQuestionType.SingleSelect:
                return 'singleSelect';
            case types.ChatQuestionType.MultiSelect:
                return 'multiSelect';
            default:
                return 'text';
        }
    }

    function stringToQuestionType(type: 'text' | 'singleSelect' | 'multiSelect'): vscode.ChatQuestionType {
        switch (type) {
            case 'text':
                return types.ChatQuestionType.Text;
            case 'singleSelect':
                return types.ChatQuestionType.SingleSelect;
            case 'multiSelect':
                return types.ChatQuestionType.MultiSelect;
            default:
                return types.ChatQuestionType.Text;
        }
    }

    function from(part: vscode.ChatResponseQuestionCarouselPart): Dto<IChatQuestionCarousel> {
        return {
            kind: 'questionCarousel',
            questions: part.questions.map((q) => ({
                id: q.id,
                type: questionTypeToString(q.type),
                title: q.title,
                message: q.message ? MarkdownString.from(q.message) : undefined,
                options: q.options?.map((opt) => ({ id: opt.id, label: opt.label, value: String(opt.value) })),
                defaultValue: q.defaultValue,
                allowFreeformInput: q.allowFreeformInput
            })),
            allowSkip: part.allowSkip
        };
    }

    function to(part: Dto<IChatQuestionCarousel>): vscode.ChatResponseQuestionCarouselPart {
        const questions = part.questions.map(
            (q) =>
                new types.ChatQuestion(q.id, stringToQuestionType(q.type), q.title, {
                    message: q.message
                        ? typeof q.message === 'string'
                            ? new types.MarkdownString(q.message)
                            : MarkdownString.to(q.message)
                        : undefined,
                    options: q.options?.map((opt) => ({ id: opt.id, label: opt.label, value: opt.value })),
                    defaultValue: q.defaultValue,
                    allowFreeformInput: q.allowFreeformInput
                })
        );
        return new types.ChatResponseQuestionCarouselPart(questions, part.allowSkip);
    }
    return { from, to };
})();

export const ChatResponseFilesPart = {
    from(this: void, part: vscode.ChatResponseFileTreePart): IChatTreeData {
        const { value, baseUri } = part;
        function convert(
            items: vscode.ChatResponseFileTree[],
            baseUri: URI
        ): extHostProtocol.IChatResponseProgressFileTreeData[] {
            return items.map((item) => {
                const myUri = URI.joinPath(baseUri, item.name);
                return { label: item.name, uri: myUri, children: item.children && convert(item.children, myUri) };
            });
        }
        return {
            kind: 'treeData',
            treeData: { label: basename(baseUri), uri: baseUri, children: convert(value, baseUri) }
        };
    },
    to(this: void, part: Dto<IChatTreeData>): vscode.ChatResponseFileTreePart {
        const treeData = revive<extHostProtocol.IChatResponseProgressFileTreeData>(part.treeData);
        function convert(items: extHostProtocol.IChatResponseProgressFileTreeData[]): vscode.ChatResponseFileTree[] {
            return items.map((item) => {
                return { name: item.label, children: item.children && convert(item.children) };
            });
        }

        const baseUri = treeData.uri;
        const items = treeData.children ? convert(treeData.children) : [];
        return new types.ChatResponseFileTreePart(items, baseUri);
    }
};

export const ChatResponseMultiDiffPart = {
    from(this: void, part: vscode.ChatResponseMultiDiffPart): IChatMultiDiffDataSerialized {
        return {
            kind: 'multiDiffData',
            multiDiffData: {
                title: part.title,
                resources: part.value.map((entry) => ({
                    originalUri: entry.originalUri,
                    modifiedUri: entry.modifiedUri,
                    goToFileUri: entry.goToFileUri,
                    added: entry.added,
                    removed: entry.removed
                }))
            },
            readOnly: part.readOnly
        };
    },
    to(this: void, part: IChatMultiDiffDataSerialized): vscode.ChatResponseMultiDiffPart {
        const resources = part.multiDiffData.resources.map((resource) => ({
            originalUri: resource.originalUri ? URI.revive(resource.originalUri) : undefined,
            modifiedUri: resource.modifiedUri ? URI.revive(resource.modifiedUri) : undefined,
            goToFileUri: resource.goToFileUri ? URI.revive(resource.goToFileUri) : undefined,
            added: resource.added,
            removed: resource.removed
        }));
        return new types.ChatResponseMultiDiffPart(resources, part.multiDiffData.title, part.readOnly);
    }
};

export const ChatResponseAnchorPart = {
    from(this: void, part: vscode.ChatResponseAnchorPart): Dto<IChatContentInlineReference> {
        // Work around type-narrowing confusion between vscode.Uri and URI
        const isUri = (thing: unknown): thing is vscode.Uri => URI.isUri(thing);
        const isSymbolInformation = (thing: object): thing is vscode.SymbolInformation => 'name' in thing;

        return {
            kind: 'inlineReference',
            name: part.title,
            inlineReference: isUri(part.value)
                ? part.value
                : isSymbolInformation(part.value)
                  ? WorkspaceSymbol.from(part.value)
                  : Location.from(part.value)
        };
    },

    to(this: void, part: Dto<IChatContentInlineReference>): vscode.ChatResponseAnchorPart {
        const value = revive<IChatContentInlineReference>(part);
        return new types.ChatResponseAnchorPart(
            URI.isUri(value.inlineReference)
                ? value.inlineReference
                : 'location' in value.inlineReference
                  ? (WorkspaceSymbol.to(value.inlineReference) as vscode.SymbolInformation)
                  : Location.to(value.inlineReference),
            part.name
        );
    }
};

export const ChatResponseProgressPart = {
    from(this: void, part: vscode.ChatResponseProgressPart): Dto<IChatProgressMessage> {
        return { kind: 'progressMessage', content: MarkdownString.from(part.value) };
    },
    to(this: void, part: Dto<IChatProgressMessage>): vscode.ChatResponseProgressPart {
        return new types.ChatResponseProgressPart(part.content.value);
    }
};

export const ChatResponseThinkingProgressPart = {
    from(this: void, part: vscode.ChatResponseThinkingProgressPart): Dto<IChatThinkingPart> {
        return { kind: 'thinking', value: part.value, id: part.id, metadata: part.metadata };
    },
    to(this: void, part: Dto<IChatThinkingPart>): vscode.ChatResponseThinkingProgressPart {
        return new types.ChatResponseThinkingProgressPart(part.value ?? '', part.id, part.metadata);
    }
};

export const ChatResponseHookPart = {
    from(this: void, part: vscode.ChatResponseHookPart): Dto<IChatHookPart> {
        return {
            kind: 'hook',
            hookType: part.hookType,
            stopReason: part.stopReason,
            systemMessage: part.systemMessage,
            metadata: part.metadata
        };
    },
    to(this: void, part: Dto<IChatHookPart>): vscode.ChatResponseHookPart {
        return new types.ChatResponseHookPart(part.hookType, part.stopReason, part.systemMessage, part.metadata);
    }
};

export const ChatResponseVoiceProgressPart = {
    from(this: void, part: vscode.ChatResponseVoiceProgressPart): Dto<IChatVoiceProgressPart> {
        return { kind: 'voiceProgress', id: part.id, value: part.value };
    }
};

export const ChatResponseAutoModeResolutionPart = {
    from(this: void, part: vscode.ChatResponseAutoModeResolutionPart): Dto<IChatAutoModeResolutionPart> {
        return { kind: 'autoModeResolution', resolved: part.resolvedModel };
    },
    to(this: void, part: Dto<IChatAutoModeResolutionPart>): vscode.ChatResponseAutoModeResolutionPart {
        return new types.ChatResponseAutoModeResolutionPart(part.resolved);
    }
};

export const ChatResponseWarningPart = {
    from(this: void, part: vscode.ChatResponseWarningPart): Dto<IChatWarningMessage> {
        return { kind: 'warning', content: MarkdownString.from(part.value) };
    },
    to(this: void, part: Dto<IChatWarningMessage>): vscode.ChatResponseWarningPart {
        return new types.ChatResponseWarningPart(part.content.value);
    }
};

export const ChatResponseInfoPart = {
    from(this: void, part: vscode.ChatResponseInfoPart): Dto<IChatInfoMessage> {
        return { kind: 'info', content: MarkdownString.from(part.value) };
    },
    to(this: void, part: Dto<IChatInfoMessage>): vscode.ChatResponseInfoPart {
        return new types.ChatResponseInfoPart(part.content.value);
    }
};

export const ChatResponseExtensionsPart = {
    from(this: void, part: vscode.ChatResponseExtensionsPart): Dto<IChatExtensionsContent> {
        return { kind: 'extensions', extensions: part.extensions };
    }
};

export const ChatResponsePullRequestPart = {
    from(
        this: void,
        part: Omit<vscode.ChatResponsePullRequestPart, 'command'> & { command?: vscode.Command },
        commandsConverter: CommandsConverter,
        commandDisposables: DisposableStore
    ): Dto<IChatPullRequestContent> {
        // If the command isn't in the converter, then this session may have been restored, and the command args don't exist anymore
        let command: extHostProtocol.ICommandDto;
        if (!part.command) {
            if (!part.uri) {
                throw new Error('Pull request part must have a command if URI is provided');
            }
            command = { title: 'Open Pull Request', id: 'vscode.open', arguments: [part.uri] };
        } else {
            command = commandsConverter.toInternal(part.command, commandDisposables);
        }
        return {
            kind: 'pullRequest',
            author: part.author,
            title: part.title,
            description: part.description,
            uri: part.uri,
            linkTag: part.linkTag,
            command
        };
    }
};

export const ChatResponseMovePart = {
    from(this: void, part: vscode.ChatResponseMovePart): Dto<IChatMoveMessage> {
        return { kind: 'move', uri: part.uri, range: Range.from(part.range) };
    },
    to(this: void, part: Dto<IChatMoveMessage>): vscode.ChatResponseMovePart {
        return new types.ChatResponseMovePart(URI.revive(part.uri), Range.to(part.range));
    }
};

export const ChatToolInvocationPart = (() => {
    function from(part: vscode.ChatToolInvocationPart) {
        // Check if toolSpecificData is ChatMcpToolInvocationData (has input and output)
        // If so, convert to resultDetails for rendering via ChatInputOutputMarkdownProgressPart
        let resultDetails: IToolResultInputOutputDetails | undefined;
        let toolSpecificData: ReturnType<typeof convertToolSpecificData> | undefined;

        if (part.toolSpecificData && isChatMcpToolInvocationData(part.toolSpecificData)) {
            // Convert ChatMcpToolInvocationData to IToolResultInputOutputDetails
            resultDetails = convertMcpToResultDetails(part.toolSpecificData, part.isError);
            toolSpecificData = undefined; // MCP data goes to resultDetails, not toolSpecificData
        } else {
            toolSpecificData = part.toolSpecificData ? convertToolSpecificData(part.toolSpecificData) : undefined;
        }

        const presentation =
            part.presentation === 'hidden'
                ? ToolInvocationPresentation.Hidden
                : part.presentation === 'hiddenAfterComplete'
                  ? ToolInvocationPresentation.HiddenAfterComplete
                  : undefined;

        // When isComplete is explicitly set (not undefined), use the update DTO to enable
        // live tool invocation updates. Extensions can push with isComplete: false to start
        // an in-progress invocation, then push again with isComplete: true to complete it.
        if (part.enablePartialUpdate) {
            return {
                kind: 'externalToolInvocationUpdate' as const,
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                isComplete: !!part.isComplete,
                invocationMessage: part.invocationMessage ? MarkdownString.from(part.invocationMessage) : undefined,
                pastTenseMessage: part.pastTenseMessage ? MarkdownString.from(part.pastTenseMessage) : undefined,
                toolSpecificData,
                subagentInvocationId: part.subAgentInvocationId,
                resultDetails
            };
        }

        // Convert extension API ChatToolInvocationPart to internal serialized format (legacy path)
        return {
            kind: 'toolInvocationSerialized' as const,
            toolCallId: part.toolCallId,
            toolId: part.toolName,
            invocationMessage: part.invocationMessage ? MarkdownString.from(part.invocationMessage) : part.toolName,
            originMessage: part.originMessage ? MarkdownString.from(part.originMessage) : undefined,
            pastTenseMessage: part.pastTenseMessage ? MarkdownString.from(part.pastTenseMessage) : undefined,
            isConfirmed: part.isConfirmed,
            isComplete: true,
            source: ToolDataSource.External,
            // isError: part.isError ?? false,
            toolSpecificData,
            resultDetails,
            presentation,
            subAgentInvocationId: part.subAgentInvocationId
        };
    }

    function isChatMcpToolInvocationData(data: unknown): data is vscode.ChatMcpToolInvocationData {
        return (
            data !== null &&
            typeof data === 'object' &&
            'input' in data &&
            typeof data.input === 'string' &&
            'output' in data &&
            Array.isArray(data.output)
        );
    }

    function convertMcpToResultDetails(
        data: vscode.ChatMcpToolInvocationData,
        isError?: boolean
    ): IToolResultInputOutputDetails {
        return {
            input: data.input,
            output: data.output.map((o) => {
                const isText = o.mimeType.startsWith('text/');
                return {
                    type: 'embed' as const,
                    mimeType: o.mimeType,
                    value: isText ? VSBuffer.wrap(o.data).toString() : encodeBase64(VSBuffer.wrap(o.data)),
                    isText: isText
                };
            }),
            isError: isError ?? false
        };
    }

    function convertToolSpecificData(
        data:
            | Exclude<NonNullable<vscode.ChatToolInvocationPart['toolSpecificData']>, vscode.ChatMcpToolInvocationData>
            | { command: string; language: string }
    ) {
        // Convert extension API terminal tool data to internal format
        if ('command' in data && 'language' in data) {
            return { kind: 'terminal' as const, command: data.command, language: data.language };
        } else if ('commandLine' in data && 'language' in data) {
            const presentationOverrides =
                data.presentationOverrides && typeof data.presentationOverrides.commandLine === 'string'
                    ? {
                          commandLine: data.presentationOverrides.commandLine,
                          language: data.presentationOverrides.language
                      }
                    : undefined;
            const result: IChatTerminalToolInvocationData = {
                kind: 'terminal' as const,
                presentationOverrides,
                commandLine: data.commandLine,
                language: data.language,
                terminalCommandOutput: typeof data.output?.text === 'string' ? { text: data.output.text } : undefined,
                terminalCommandState: data.state
                    ? { exitCode: data.state.exitCode, duration: data.state.duration }
                    : undefined
            };

            return result;
        } else if ('todoList' in data && Array.isArray(data.todoList)) {
            // Convert extension API todo tool data to internal format
            return {
                kind: 'todoList' as const,
                todoList: data.todoList.map((todo) => ({
                    id: String(todo.id),
                    title: todo.title,
                    status: todoStatusEnumToString(todo.status)
                }))
            };
        } else if ('input' in data && 'output' in data && !Array.isArray(data.output)) {
            // Convert extension API simple tool invocation data to internal format
            return {
                kind: 'simpleToolInvocation' as const,
                input: typeof data.input === 'string' ? data.input : '',
                output: typeof data.output === 'string' ? data.output : ''
            };
        } else if (data && 'values' in data && Array.isArray(data.values)) {
            // Convert extension API resources tool data to internal format
            return {
                kind: 'resources' as const,
                values: data.values.map((v) => {
                    if (v instanceof types.Location) {
                        return { uri: URI.revive(v.uri), range: Range.from(v.range) };
                    } else {
                        return URI.revive(v as vscode.Uri);
                    }
                })
            };
        } else if (data instanceof types.ChatSubagentToolInvocationData) {
            // Convert extension API subagent tool data to internal format
            return {
                kind: 'subagent' as const,
                description: data.description,
                agentName: data.agentName,
                prompt: data.prompt,
                result: data.result,
                modelName: data.modelName
            };
        }
        return data;
    }

    function todoStatusEnumToString(
        status: types.ChatTodoStatus | string
    ): 'not-started' | 'in-progress' | 'completed' {
        // Handle enum values
        switch (status) {
            case types.ChatTodoStatus.NotStarted:
                return 'not-started';
            case types.ChatTodoStatus.InProgress:
                return 'in-progress';
            case types.ChatTodoStatus.Completed:
                return 'completed';
            default:
                return 'not-started';
        }
    }

    function todoStatusStringToEnum(status: string): types.ChatTodoStatus {
        switch (status) {
            case 'not-started':
                return types.ChatTodoStatus.NotStarted;
            case 'in-progress':
                return types.ChatTodoStatus.InProgress;
            case 'completed':
                return types.ChatTodoStatus.Completed;
            default:
                return types.ChatTodoStatus.NotStarted;
        }
    }

    function to(
        part: Omit<types.ChatToolInvocationPart, 'toolSpecificData'> & {
            toolId?: string;
            toolSpecificData?: InternalToolData;
        }
    ) {
        const toolInvocation = new types.ChatToolInvocationPart(
            part.toolId || part.toolName,
            part.toolCallId,
            part.errorMessage
        );

        if (part.invocationMessage) {
            toolInvocation.invocationMessage = part.invocationMessage;
        }
        if (part.originMessage) {
            toolInvocation.originMessage = part.originMessage;
        }
        if (part.pastTenseMessage) {
            toolInvocation.pastTenseMessage = part.pastTenseMessage;
        }
        if (part.isConfirmed !== undefined) {
            toolInvocation.isConfirmed = part.isConfirmed;
        }
        if (part.isComplete !== undefined) {
            toolInvocation.isComplete = part.isComplete;
        }
        if (part.toolSpecificData) {
            Object.assign(toolInvocation, {
                toolSpecificData: convertFromInternalToolSpecificData(part.toolSpecificData)
            });
        }
        toolInvocation.subAgentInvocationId = part.subAgentInvocationId;
        toolInvocation.subAgentName = part.subAgentName;

        return toolInvocation;
    }

    type InternalToolData =
        | NonNullable<IChatToolInvocationSerialized['toolSpecificData']>
        | { kind: 'terminal'; command: string; language: string }
        | { kind: 'terminal2'; commandLine: IChatTerminalToolInvocationData['commandLine']; language: string };
    function convertFromInternalToolSpecificData(data: InternalToolData) {
        // Convert internal terminal tool data to extension API format
        if (data.kind === 'terminal') {
            if ('commandLine' in data && data.commandLine) {
                // New format with commandLine
                const result: vscode.ChatTerminalToolInvocationData & {
                    output?: { text: string; truncated?: boolean; lineCount?: number };
                } = { commandLine: data.commandLine, language: data.language };

                // Map internal 'terminalCommandOutput' -> extension 'output'
                if (data.terminalCommandOutput) {
                    result.output = {
                        text: data.terminalCommandOutput.text,
                        truncated: data.terminalCommandOutput.truncated,
                        lineCount: data.terminalCommandOutput.lineCount
                    };
                }

                // Map internal 'terminalCommandState' -> extension 'state'
                if (data.terminalCommandState) {
                    result.state = {
                        exitCode: data.terminalCommandState.exitCode,
                        duration: data.terminalCommandState.duration
                    };
                }

                return result;
            } else {
                // Legacy format with command
                return { command: 'command' in data ? data.command : undefined, language: data.language };
            }
        } else if (data.kind === 'terminal2') {
            return { commandLine: data.commandLine, language: data.language };
        } else if (data.kind === 'todoList') {
            // Convert internal todo tool data to extension API format
            return {
                todoList: data.todoList.map((todo, index: number) => {
                    const parsed = Number(todo.id);
                    const id = Number.isFinite(parsed) ? parsed : index;
                    return { id, title: todo.title, status: todoStatusStringToEnum(todo.status) };
                })
            };
        }
        return data;
    }
    return { from, to };
})();

export const ChatTask = {
    from(this: void, part: vscode.ChatResponseProgressPart2): IChatTaskDto {
        return { kind: 'progressTask', content: MarkdownString.from(part.value) };
    }
};

export const ChatTaskResult = {
    from(this: void, part: string | void): Dto<IChatTaskResult> {
        return {
            kind: 'progressTaskResult',
            content: typeof part === 'string' ? MarkdownString.from(part) : undefined
        };
    }
};

export const ChatResponseCommandButtonPart = {
    from(
        this: void,
        part: vscode.ChatResponseCommandButtonPart,
        commandsConverter: CommandsConverter,
        commandDisposables: DisposableStore
    ): Dto<IChatCommandButton> {
        // If the command isn't in the converter, then this session may have been restored, and the command args don't exist anymore
        const command = commandsConverter.toInternal(part.value, commandDisposables) ?? {
            command: part.value.command,
            title: part.value.title
        };
        return { kind: 'command', command };
    },
    to(
        this: void,
        part: Dto<IChatCommandButton>,
        commandsConverter: CommandsConverter
    ): vscode.ChatResponseCommandButtonPart {
        // If the command isn't in the converter, then this session may have been restored, and the command args don't exist anymore
        return new types.ChatResponseCommandButtonPart(
            commandsConverter.fromInternal(part.command) ?? { command: part.command.id, title: part.command.title }
        );
    }
};

export const ChatResponseTextEditPart = {
    from(this: void, part: vscode.ChatResponseTextEditPart): Dto<IChatTextEdit> {
        return {
            kind: 'textEdit',
            uri: part.uri,
            edits: part.edits.map((e) => TextEdit.from(e)),
            done: part.isDone,
            ...(part.autoTier !== undefined ? { autoTier: part.autoTier } : {})
        };
    },
    to(this: void, part: Dto<IChatTextEdit>): vscode.ChatResponseTextEditPart {
        const result = new types.ChatResponseTextEditPart(
            URI.revive(part.uri),
            part.edits.map((e) => TextEdit.to(e))
        );
        result.isDone = part.done;
        result.autoTier = part.autoTier;
        return result;
    }
};

export const NotebookEdit = {
    from(this: void, edit: vscode.NotebookEdit): extHostProtocol.ICellEditOperationDto {
        if (edit.newCellMetadata) {
            return { editType: CellEditType.Metadata, index: edit.range.start, metadata: edit.newCellMetadata };
        } else if (edit.newNotebookMetadata) {
            return { editType: CellEditType.DocumentMetadata, metadata: edit.newNotebookMetadata };
        } else {
            return {
                editType: CellEditType.Replace,
                index: edit.range.start,
                count: edit.range.end - edit.range.start,
                cells: edit.newCells.map(NotebookCellData.from)
            };
        }
    }
};

export const ChatResponseNotebookEditPart = {
    from(this: void, part: vscode.ChatResponseNotebookEditPart): extHostProtocol.IChatNotebookEditDto {
        return {
            kind: 'notebookEdit',
            uri: part.uri,
            edits: part.edits.map(NotebookEdit.from),
            done: part.isDone,
            ...(part.autoTier !== undefined ? { autoTier: part.autoTier } : {})
        };
    }
};

export const ChatResponseWorkspaceEditPart = {
    from(this: void, part: vscode.ChatResponseWorkspaceEditPart): IChatWorkspaceEdit {
        return {
            kind: 'workspaceEdit',
            edits: part.edits.map((e) => ({ oldResource: e.oldResource, newResource: e.newResource }))
        };
    }
};

export const ChatResponseReferencePart = {
    from(this: void, part: types.ChatResponseReferencePart): Dto<IChatContentReference> {
        const iconPath = ThemeIcon.isThemeIcon(part.iconPath)
            ? part.iconPath
            : URI.isUri(part.iconPath)
              ? { light: URI.revive(part.iconPath) }
              : part.iconPath &&
                  'light' in part.iconPath &&
                  'dark' in part.iconPath &&
                  URI.isUri(part.iconPath.light) &&
                  URI.isUri(part.iconPath.dark)
                ? { light: URI.revive(part.iconPath.light), dark: URI.revive(part.iconPath.dark) }
                : undefined;

        if (typeof part.value === 'object' && 'variableName' in part.value) {
            return {
                kind: 'reference',
                reference: {
                    variableName: part.value.variableName,
                    value:
                        URI.isUri(part.value.value) || !part.value.value
                            ? part.value.value
                            : Location.from(part.value.value as vscode.Location)
                },
                iconPath,
                options: part.options
            };
        }

        return {
            kind: 'reference',
            reference:
                URI.isUri(part.value) || typeof part.value === 'string'
                    ? part.value
                    : Location.from(<vscode.Location>part.value),
            iconPath,
            options: part.options
        };
    },
    to(this: void, part: Dto<IChatContentReference>): vscode.ChatResponseReferencePart {
        const value = revive<IChatContentReference>(part);

        const mapValue = (value: URI | languages.Location): vscode.Uri | vscode.Location =>
            URI.isUri(value) ? value : Location.to(value);

        return new types.ChatResponseReferencePart(
            typeof value.reference === 'string'
                ? value.reference
                : 'variableName' in value.reference
                  ? {
                        variableName: value.reference.variableName,
                        value: value.reference.value && mapValue(value.reference.value)
                    }
                  : mapValue(value.reference)
        ) as vscode.ChatResponseReferencePart; // 'value' is extended with variableName
    }
};

export const ChatResponseCodeCitationPart = {
    from(this: void, part: vscode.ChatResponseCodeCitationPart): Dto<IChatCodeCitation> {
        return { kind: 'codeCitation', value: part.value, license: part.license, snippet: part.snippet };
    }
};

export const ChatResponsePart = (() => {
    function from(
        part: vscode.ExtendedChatResponsePart,
        commandsConverter: CommandsConverter,
        commandDisposables: DisposableStore
    ): extHostProtocol.IChatProgressDto {
        if (part instanceof types.ChatResponseMarkdownPart) {
            return ChatResponseMarkdownPart.from(part);
        } else if (part instanceof types.ChatResponseAnchorPart) {
            return ChatResponseAnchorPart.from(part);
        } else if (part instanceof types.ChatResponseReferencePart) {
            return ChatResponseReferencePart.from(part);
        } else if (part instanceof types.ChatResponseProgressPart) {
            return ChatResponseProgressPart.from(part);
        } else if (part instanceof types.ChatResponseThinkingProgressPart) {
            return ChatResponseThinkingProgressPart.from(part);
        } else if (part instanceof types.ChatResponseHookPart) {
            return ChatResponseHookPart.from(part);
        } else if (part instanceof types.ChatResponseVoiceProgressPart) {
            return ChatResponseVoiceProgressPart.from(part);
        } else if (part instanceof types.ChatResponseFileTreePart) {
            return ChatResponseFilesPart.from(part);
        } else if (part instanceof types.ChatResponseMultiDiffPart) {
            return ChatResponseMultiDiffPart.from(part);
        } else if (part instanceof types.ChatResponseCommandButtonPart) {
            return ChatResponseCommandButtonPart.from(part, commandsConverter, commandDisposables);
        } else if (part instanceof types.ChatResponseTextEditPart) {
            return ChatResponseTextEditPart.from(part);
        } else if (part instanceof types.ChatResponseNotebookEditPart) {
            return ChatResponseNotebookEditPart.from(part);
        } else if (part instanceof types.ChatResponseMarkdownWithVulnerabilitiesPart) {
            return ChatResponseMarkdownWithVulnerabilitiesPart.from(part);
        } else if (part instanceof types.ChatResponseCodeblockUriPart) {
            return ChatResponseCodeblockUriPart.from(part);
        } else if (part instanceof types.ChatResponseWarningPart) {
            return ChatResponseWarningPart.from(part);
        } else if (part instanceof types.ChatResponseInfoPart) {
            return ChatResponseInfoPart.from(part);
        } else if (part instanceof types.ChatResponseConfirmationPart) {
            return ChatResponseConfirmationPart.from(part);
        } else if (part instanceof types.ChatResponseQuestionCarouselPart) {
            return ChatResponseQuestionCarouselPart.from(part);
        } else if (part instanceof types.ChatResponseCodeCitationPart) {
            return ChatResponseCodeCitationPart.from(part);
        } else if (part instanceof types.ChatResponseMovePart) {
            return ChatResponseMovePart.from(part);
        } else if (part instanceof types.ChatResponseExtensionsPart) {
            return ChatResponseExtensionsPart.from(part);
        } else if (part instanceof types.ChatResponsePullRequestPart) {
            return ChatResponsePullRequestPart.from(part, commandsConverter, commandDisposables);
        } else if (part instanceof types.ChatToolInvocationPart) {
            return ChatToolInvocationPart.from(part);
        } else if (part instanceof types.ChatResponseWorkspaceEditPart) {
            return ChatResponseWorkspaceEditPart.from(part);
        } else if (part instanceof types.ChatResponseAutoModeResolutionPart) {
            return ChatResponseAutoModeResolutionPart.from(part);
        }

        return { kind: 'markdownContent', content: MarkdownString.from('') };
    }

    function to(
        part: extHostProtocol.IChatProgressDto,
        commandsConverter: CommandsConverter
    ): vscode.ChatResponsePart | undefined {
        switch (part.kind) {
            case 'reference':
                return ChatResponseReferencePart.to(part);
            case 'markdownContent':
            case 'inlineReference':
            case 'progressMessage':
            case 'treeData':
            case 'command':
                return toContent(part, commandsConverter);
        }
        return undefined;
    }

    function toContent(
        part: extHostProtocol.IChatContentProgressDto,
        commandsConverter: CommandsConverter
    ):
        | vscode.ChatResponseMarkdownPart
        | vscode.ChatResponseFileTreePart
        | vscode.ChatResponseAnchorPart
        | vscode.ChatResponseCommandButtonPart
        | undefined {
        switch (part.kind) {
            case 'markdownContent':
                return ChatResponseMarkdownPart.to(part);
            case 'inlineReference':
                return ChatResponseAnchorPart.to(part);
            case 'progressMessage':
                return undefined;
            case 'treeData':
                return ChatResponseFilesPart.to(part);
            case 'command':
                return ChatResponseCommandButtonPart.to(part, commandsConverter);
        }

        return undefined;
    }
    return { from, to, toContent };
})();

export const ChatAgentRequest = {
    to(
        this: void,
        request: IChatAgentRequest,
        location2: vscode.ChatRequestEditorData | vscode.ChatRequestNotebookData | undefined,
        model: vscode.LanguageModelChat,
        modelConfiguration: IStringDictionary<unknown> | undefined,
        diagnostics: readonly [vscode.Uri, readonly vscode.Diagnostic[]][],
        tools: Map<vscode.LanguageModelToolInformation, boolean>,
        extension: IRelaxedExtensionDescription,
        logService: ILogService
    ): vscode.ChatRequest {
        const toolReferences: IChatRequestVariableEntry[] = [];
        const variableReferences: IChatRequestVariableEntry[] = [];
        for (const v of request.variables.variables) {
            if (v.kind === 'tool') {
                toolReferences.push(v);
            } else if (v.kind === 'toolset') {
                toolReferences.push(...v.value);
            } else {
                variableReferences.push(v);
            }
        }

        const sessionId =
            LocalChatSessionUri.parseLocalSessionId(request.sessionResource) ?? request.sessionResource.toString();
        const requestWithAllProps: vscode.ChatRequest = {
            id: request.requestId,
            prompt: request.message,
            command: request.command,
            attempt: request.attempt ?? 0,
            enableCommandDetection: request.enableCommandDetection ?? true,
            isParticipantDetected: request.isParticipantDetected ?? false,
            isVoiceModeInput: request.isVoiceModeInput,
            sessionId,
            sessionResource: request.sessionResource,
            references: variableReferences.flatMap((v) => ChatPromptReference.toReferences(v, diagnostics, logService)),
            toolReferences: toolReferences.map(ChatLanguageModelToolReference.to),
            location: ChatLocation.to(request.location),
            acceptedConfirmationData: request.acceptedConfirmationData,
            rejectedConfirmationData: request.rejectedConfirmationData,
            location2,
            toolInvocationToken: Object.freeze<IToolInvocationContext>({
                sessionResource: request.sessionResource,
                requestId: request.requestId,
                workingDirectory: URI.revive(request.workingDirectory)
            }) as never,
            tools,
            model,
            modelConfiguration,
            editedFileEvents: request.editedFileEvents,
            modeInstructions: request.modeInstructions?.content,
            modeInstructions2: ChatRequestModeInstructions.to(request.modeInstructions),
            permissionLevel: request.permissionLevel,
            subAgentInvocationId: request.subAgentInvocationId,
            subAgentName: request.subAgentName,
            parentRequestId: request.parentRequestId,
            hasHooksEnabled: request.hasHooksEnabled ?? false,
            hooks: request.hooks ? ChatRequestHooksConverter.to(request.hooks) : undefined,
            isSystemInitiated: request.isSystemInitiated
        };

        if (!isProposedApiEnabled(extension, 'chatParticipantPrivate')) {
            Reflect.deleteProperty(requestWithAllProps, 'id');
            Reflect.deleteProperty(requestWithAllProps, 'attempt');
            Reflect.deleteProperty(requestWithAllProps, 'enableCommandDetection');
            Reflect.deleteProperty(requestWithAllProps, 'isParticipantDetected');
            Reflect.deleteProperty(requestWithAllProps, 'isVoiceModeInput');
            Reflect.deleteProperty(requestWithAllProps, 'location');
            Reflect.deleteProperty(requestWithAllProps, 'location2');
            Reflect.deleteProperty(requestWithAllProps, 'editedFileEvents');
            Reflect.deleteProperty(requestWithAllProps, 'sessionId');
            Reflect.deleteProperty(requestWithAllProps, 'subAgentInvocationId');
            Reflect.deleteProperty(requestWithAllProps, 'subAgentName');
            Reflect.deleteProperty(requestWithAllProps, 'parentRequestId');
            Reflect.deleteProperty(requestWithAllProps, 'hasHooksEnabled');
            Reflect.deleteProperty(requestWithAllProps, 'hooks');
        }

        if (!isProposedApiEnabled(extension, 'chatParticipantAdditions')) {
            delete requestWithAllProps.acceptedConfirmationData;
            delete requestWithAllProps.rejectedConfirmationData;
            Reflect.deleteProperty(requestWithAllProps, 'tools');
        }

        return requestWithAllProps;
    }
};

export const ChatLocation = {
    to(this: void, loc: ChatAgentLocation): types.ChatLocation {
        switch (loc) {
            case ChatAgentLocation.Notebook:
                return types.ChatLocation.Notebook;
            case ChatAgentLocation.Terminal:
                return types.ChatLocation.Terminal;
            case ChatAgentLocation.Chat:
                return types.ChatLocation.Panel;
            case ChatAgentLocation.EditorInline:
                return types.ChatLocation.Editor;
        }
    },

    from(this: void, loc: types.ChatLocation): ChatAgentLocation {
        switch (loc) {
            case types.ChatLocation.Notebook:
                return ChatAgentLocation.Notebook;
            case types.ChatLocation.Terminal:
                return ChatAgentLocation.Terminal;
            case types.ChatLocation.Panel:
                return ChatAgentLocation.Chat;
            case types.ChatLocation.Editor:
                return ChatAgentLocation.EditorInline;
        }
    }
};

export const ChatSessionCustomizationType = {
    from(this: void, type: types.ChatSessionCustomizationType): string {
        return type.id;
    },

    to(this: void, id: string): types.ChatSessionCustomizationType {
        switch (id) {
            case 'agent':
                return types.ChatSessionCustomizationType.Agent;
            case 'skill':
                return types.ChatSessionCustomizationType.Skill;
            case 'instructions':
                return types.ChatSessionCustomizationType.Instructions;
            case 'prompt':
                return types.ChatSessionCustomizationType.Prompt;
            case 'hook':
                return types.ChatSessionCustomizationType.Hook;
            case 'plugins':
                return types.ChatSessionCustomizationType.Plugins;
            default:
                return new types.ChatSessionCustomizationType(id);
        }
    }
};

export const ChatPromptReference = (() => {
    function toReferences(
        variable: IChatRequestVariableEntry,
        diagnostics: readonly [vscode.Uri, readonly vscode.Diagnostic[]][],
        logService: ILogService
    ): vscode.ChatPromptReference[] {
        const reference = to(variable, diagnostics, logService);
        if (!reference) {
            return [];
        }

        const element = isElementVariableEntry(variable) ? variable : undefined;
        if (!element) {
            return [reference];
        }

        const imageData = coerceImageBuffer(element.imageData);
        if (!imageData) {
            return [reference];
        }

        return [
            reference,
            {
                id: `${variable.id}-screenshot`,
                name: `${variable.name} screenshot`,
                value: new types.ChatReferenceBinaryData(element.imageMimeType ?? 'image/png', () =>
                    Promise.resolve(imageData)
                )
            }
        ];
    }

    function to(
        variable: IChatRequestVariableEntry,
        diagnostics: readonly [vscode.Uri, readonly vscode.Diagnostic[]][],
        logService: ILogService
    ): vscode.ChatPromptReference | undefined {
        let value: vscode.ChatPromptReference['value'] = variable.value;
        if (!value) {
            let varStr: string;
            try {
                varStr = JSON.stringify(variable);
            } catch {
                varStr = `kind=${variable.kind}, id=${variable.id}, name=${variable.name}`;
            }

            logService.error(`[ChatPromptReference] Ignoring invalid reference in variable: ${varStr}`);
            return undefined;
        }

        if (isUriComponents(value)) {
            value = URI.revive(value);
        } else if (
            value &&
            typeof value === 'object' &&
            'uri' in value &&
            'range' in value &&
            isUriComponents(value.uri)
        ) {
            value = Location.to(revive(value));
        } else if (isImageVariableEntry(variable)) {
            const ref = variable.references?.[0]?.reference;
            value = new types.ChatReferenceBinaryData(
                variable.mimeType ?? 'image/png',
                () => Promise.resolve(new Uint8Array(Object.values(variable.value as number[]))),
                ref && URI.isUri(ref) ? ref : undefined,
                variable.isPasted,
                variable.isURL
            );
        } else if (variable.kind === 'diagnostic') {
            const filterSeverity: vscode.DiagnosticSeverity | undefined =
                variable.filterSeverity && DiagnosticSeverity.to(variable.filterSeverity);
            const filterUri = variable.filterUri && URI.revive(variable.filterUri).toString();
            value = new types.ChatReferenceDiagnostic(
                diagnostics
                    .map(([uri, d]): [vscode.Uri, vscode.Diagnostic[]] => {
                        if (variable.filterUri && uri.toString() !== filterUri) {
                            return [uri, []];
                        }

                        return [
                            uri,
                            d.filter((d) => {
                                if (filterSeverity && d.severity > filterSeverity) {
                                    return false;
                                }
                                if (
                                    variable.filterRange &&
                                    !editorRange.Range.areIntersectingOrTouching(
                                        variable.filterRange,
                                        Range.from(d.range)
                                    )
                                ) {
                                    return false;
                                }

                                return true;
                            })
                        ];
                    })
                    .filter(([, d]) => d.length > 0)
            );
        }
        let toolReferences;
        if (isPromptFileVariableEntry(variable) || isPromptTextVariableEntry(variable)) {
            if (variable.toolReferences) {
                toolReferences = ChatLanguageModelToolReferences.to(variable.toolReferences);
            }
        }

        return {
            id: variable.id,
            name: variable.name,
            range: variable.range && [variable.range.start, variable.range.endExclusive],
            toolReferences,
            value,
            modelDescription: variable.modelDescription
        };
    }
    return { toReferences, to };
})();

export const ChatLanguageModelToolReference = {
    to(this: void, variable: IChatRequestVariableEntry): vscode.ChatLanguageModelToolReference {
        const value = variable.value;
        if (value) {
            throw new Error('Invalid tool reference');
        }

        return { name: variable.id, range: variable.range && [variable.range.start, variable.range.endExclusive] };
    }
};

const ChatLanguageModelToolReferences = {
    to(this: void, variables: readonly ChatRequestToolReferenceEntry[]): vscode.ChatLanguageModelToolReference[] {
        const toolReferences = [];
        for (const v of variables) {
            if (v.kind === 'tool') {
                toolReferences.push(ChatLanguageModelToolReference.to(v));
            } else if (v.kind === 'toolset') {
                toolReferences.push(...v.value.map(ChatLanguageModelToolReference.to));
            } else {
                throw new Error('Invalid tool reference in prompt variables');
            }
        }
        return toolReferences;
    }
};

export const ChatRequestModeInstructions = {
    to(
        this: void,
        mode: IChatRequestModeInstructions | Dto<IChatRequestModeInstructions> | undefined
    ): vscode.ChatRequestModeInstructions | undefined {
        if (mode) {
            return {
                uri: URI.revive(mode.uri),
                name: mode.name,
                content: mode.content,
                toolReferences: ChatLanguageModelToolReferences.to(revive(mode.toolReferences)),
                allowedSubagents: mode.allowedSubagents,
                metadata: mode.metadata,
                isBuiltin: mode.isBuiltin
            };
        }
        return undefined;
    },

    from(this: void, mode: vscode.ChatRequestModeInstructions | undefined): IChatRequestModeInstructions | undefined {
        if (mode) {
            return {
                uri: mode.uri,
                name: mode.name,
                content: mode.content,
                toolReferences:
                    mode.toolReferences?.map((ref) => ({
                        kind: 'tool' as const,
                        id: ref.name,
                        name: ref.name,
                        value: undefined,
                        range: ref.range ? { start: ref.range[0], endExclusive: ref.range[1] } : undefined
                    })) ?? [],
                allowedSubagents: mode.allowedSubagents,
                metadata: mode.metadata,
                isBuiltin: mode.isBuiltin
            };
        }
        return undefined;
    }
};

export const ChatAgentCompletionItem = {
    from(
        this: void,
        item: vscode.ChatCompletionItem,
        commandsConverter: CommandsConverter,
        disposables: DisposableStore
    ): extHostProtocol.IChatAgentCompletionItem {
        return {
            id: item.id,
            label: item.label,
            fullName: item.fullName,
            icon: item.icon?.id,
            value: item.values[0].value,
            insertText: item.insertText,
            detail: item.detail,
            documentation: item.documentation,
            command: commandsConverter.toInternal(item.command, disposables)
        };
    }
};

export const ChatAgentResult = (() => {
    function to(result: IChatAgentResult): vscode.ChatResult {
        return {
            errorDetails: result.errorDetails,
            metadata: cloneAndChange(result.metadata, revivePart),
            nextQuestion: result.nextQuestion,
            details: result.details
        };
    }
    function from(result: vscode.ChatResult): Dto<IChatAgentResult> {
        return {
            errorDetails: result.errorDetails,
            metadata: result.metadata,
            nextQuestion: result.nextQuestion,
            details: result.details
        };
    }

    function isRecord(value: unknown): value is Record<string, unknown> {
        return typeof value === 'object' && value !== null && !Array.isArray(value);
    }

    function revivePart(part: unknown): unknown {
        if (!isRecord(part)) {
            return undefined;
        }
        switch (part.$mid) {
            case MarshalledId.LanguageModelToolResult: {
                const content = cloneAndChange(part.content, revivePart);
                if (
                    isArrayOf(
                        content,
                        (item) =>
                            item instanceof types.LanguageModelTextPart ||
                            item instanceof types.LanguageModelPromptTsxPart ||
                            item instanceof types.LanguageModelDataPart
                    )
                ) {
                    return new types.LanguageModelToolResult(content);
                }
                break;
            }
            case MarshalledId.LanguageModelTextPart:
                if (isString(part.value)) {
                    return new types.LanguageModelTextPart(part.value);
                }
                break;
            case MarshalledId.LanguageModelThinkingPart:
                if (isString(part.value) || isStringArray(part.value)) {
                    return new types.LanguageModelThinkingPart(
                        part.value,
                        isString(part.id) ? part.id : undefined,
                        isRecord(part.metadata) ? part.metadata : undefined
                    );
                }
                break;
            case MarshalledId.LanguageModelPromptTsxPart:
                return new types.LanguageModelPromptTsxPart(part.value);
            case MarshalledId.LanguageModelDataPart:
                if (isString(part.mimeType)) {
                    return new types.LanguageModelDataPart(
                        reviveData(part.data),
                        part.mimeType,
                        isArrayOf(part.audience, isNumber) ? part.audience : undefined
                    );
                }
        }
        return undefined;
    }

    function reviveData(data: unknown): Uint8Array {
        // Older serialized data used Node's Buffer JSON representation.
        if (isRecord(data) && data.type === 'Buffer' && isArrayOf(data.data, isNumber)) {
            return new Uint8Array(data.data);
        }
        if (isString(data)) {
            try {
                return decodeBase64(data).buffer;
            } catch {
                return new Uint8Array(0);
            }
        }
        return new Uint8Array(0);
    }
    return { to, from };
})();

export const ChatAgentUserActionEvent = {
    to(
        this: void,
        result: IChatAgentResult,
        event: IChatUserActionEvent,
        commandsConverter: CommandsConverter
    ): vscode.ChatUserActionEvent | undefined {
        if (event.action.kind === 'vote') {
            // Is the "feedback" type
            return;
        }

        const ehResult = ChatAgentResult.to(result);
        if (event.action.kind === 'command') {
            const command = event.action.commandButton.command;
            const commandButton = {
                command: commandsConverter.fromInternal(command) ?? { command: command.id, title: command.title }
            };
            const commandAction: vscode.ChatCommandAction = { kind: 'command', commandButton };
            return { action: commandAction, result: ehResult };
        } else if (event.action.kind === 'followUp') {
            const followupAction: vscode.ChatFollowupAction = {
                kind: 'followUp',
                followup: ChatFollowup.to(event.action.followup)
            };
            return { action: followupAction, result: ehResult };
        } else if (event.action.kind === 'inlineChat') {
            return { action: { kind: 'editor', accepted: event.action.action === 'accepted' }, result: ehResult };
        } else if (event.action.kind === 'chatEditingSessionAction') {
            const outcomes = new Map([
                ['accepted', types.ChatEditingSessionActionOutcome.Accepted],
                ['rejected', types.ChatEditingSessionActionOutcome.Rejected],
                ['saved', types.ChatEditingSessionActionOutcome.Saved]
            ]);

            return {
                action: {
                    kind: 'chatEditingSessionAction',
                    outcome: outcomes.get(event.action.outcome) ?? types.ChatEditingSessionActionOutcome.Rejected,
                    uri: URI.revive(event.action.uri),
                    hasRemainingEdits: event.action.hasRemainingEdits
                },
                result: ehResult
            };
        } else if (event.action.kind === 'chatEditingHunkAction') {
            const outcomes = new Map([
                ['accepted', types.ChatEditingSessionActionOutcome.Accepted],
                ['rejected', types.ChatEditingSessionActionOutcome.Rejected]
            ]);

            return {
                action: {
                    kind: 'chatEditingHunkAction',
                    outcome: outcomes.get(event.action.outcome) ?? types.ChatEditingSessionActionOutcome.Rejected,
                    uri: URI.revive(event.action.uri),
                    hasRemainingEdits: event.action.hasRemainingEdits,
                    lineCount: event.action.lineCount,
                    linesAdded: event.action.linesAdded,
                    linesRemoved: event.action.linesRemoved
                },
                result: ehResult
            };
        } else {
            return { action: event.action, result: ehResult };
        }
    }
};

export const TerminalQuickFix = {
    from(
        this: void,
        quickFix: vscode.TerminalQuickFixTerminalCommand | vscode.TerminalQuickFixOpener | vscode.Command,
        converter: ICommandsConverter,
        disposables: DisposableStore
    ):
        | extHostProtocol.ITerminalQuickFixTerminalCommandDto
        | extHostProtocol.ITerminalQuickFixOpenerDto
        | extHostProtocol.ICommandDto
        | undefined {
        if ('terminalCommand' in quickFix) {
            return { terminalCommand: quickFix.terminalCommand, shouldExecute: quickFix.shouldExecute };
        }
        if ('uri' in quickFix) {
            return { uri: quickFix.uri };
        }
        return converter.toInternal(quickFix, disposables);
    }
};
export const TerminalCompletionItemDto = {
    from(this: void, item: vscode.TerminalCompletionItem): extHostProtocol.ITerminalCompletionItemDto {
        return { ...item, documentation: MarkdownString.fromStrict(item.documentation) };
    }
};

export const TerminalCompletionList = {
    from(
        this: void,
        completions: vscode.TerminalCompletionList | vscode.TerminalCompletionItem[],
        pathSeparator: string
    ): extHostProtocol.TerminalCompletionListDto {
        if (Array.isArray(completions)) {
            return { items: completions.map((i) => TerminalCompletionItemDto.from(i)) };
        }
        return {
            items: completions.items.map((i) => TerminalCompletionItemDto.from(i)),
            resourceOptions: completions.resourceOptions
                ? TerminalCompletionResourceOptions.from(completions.resourceOptions, pathSeparator)
                : undefined
        };
    }
};

export const TerminalCompletionResourceOptions = {
    from(
        this: void,
        resourceOptions: vscode.TerminalCompletionResourceOptions,
        pathSeparator: string
    ): extHostProtocol.TerminalCompletionResourceOptionsDto {
        return {
            ...resourceOptions,
            pathSeparator,
            cwd: resourceOptions.cwd,
            globPattern: GlobPattern.from(resourceOptions.globPattern) ?? undefined
        };
    }
};

export const PartialAcceptInfo = {
    to(this: void, info: languages.PartialAcceptInfo): types.PartialAcceptInfo {
        return { kind: PartialAcceptTriggerKind.to(info.kind), acceptedLength: info.acceptedLength };
    }
};

export const PartialAcceptTriggerKind = {
    to(this: void, kind: languages.PartialAcceptTriggerKind): types.PartialAcceptTriggerKind {
        switch (kind) {
            case languages.PartialAcceptTriggerKind.Word:
                return types.PartialAcceptTriggerKind.Word;
            case languages.PartialAcceptTriggerKind.Line:
                return types.PartialAcceptTriggerKind.Line;
            case languages.PartialAcceptTriggerKind.Suggest:
                return types.PartialAcceptTriggerKind.Suggest;
            default:
                return types.PartialAcceptTriggerKind.Unknown;
        }
    }
};

export const InlineCompletionEndOfLifeReason = {
    to: function to<T>(
        reason: languages.InlineCompletionEndOfLifeReason<T>,
        convertFn: (item: T) => vscode.InlineCompletionItem | undefined
    ): vscode.InlineCompletionEndOfLifeReason {
        if (reason.kind === languages.InlineCompletionEndOfLifeReasonKind.Ignored) {
            const supersededBy = reason.supersededBy ? convertFn(reason.supersededBy) : undefined;
            return {
                kind: types.InlineCompletionEndOfLifeReasonKind.Ignored,
                supersededBy: supersededBy,
                userTypingDisagreed: reason.userTypingDisagreed
            };
        } else if (reason.kind === languages.InlineCompletionEndOfLifeReasonKind.Accepted) {
            return { kind: types.InlineCompletionEndOfLifeReasonKind.Accepted };
        }
        return { kind: types.InlineCompletionEndOfLifeReasonKind.Rejected };
    }
};

export const InlineCompletionHintStyle = {
    from(this: void, value: types.InlineCompletionDisplayLocationKind): languages.InlineCompletionHintStyle {
        if (value === types.InlineCompletionDisplayLocationKind.Label) {
            return languages.InlineCompletionHintStyle.Label;
        } else {
            return languages.InlineCompletionHintStyle.Code;
        }
    },

    to(this: void, kind: languages.InlineCompletionHintStyle): types.InlineCompletionDisplayLocationKind {
        switch (kind) {
            case languages.InlineCompletionHintStyle.Label:
                return types.InlineCompletionDisplayLocationKind.Label;
            default:
                return types.InlineCompletionDisplayLocationKind.Code;
        }
    }
};

export const DebugTreeItem = {
    from(this: void, item: vscode.DebugTreeItem, id: number): IDebugVisualizationTreeItem {
        return {
            id,
            label: item.label,
            description: item.description,
            canEdit: item.canEdit,
            collapsibleState: (item.collapsibleState ||
                DebugTreeItemCollapsibleState.None) as DebugTreeItemCollapsibleState,
            contextValue: item.contextValue
        };
    }
};

export const LanguageModelToolSource = {
    to(this: void, source: Dto<ToolDataSource>): vscode.LanguageModelToolInformation['source'] {
        if (source.type === 'mcp') {
            return new types.LanguageModelToolMCPSource(
                source.label,
                source.serverLabel || source.label,
                source.instructions
            );
        } else if (source.type === 'extension') {
            return new types.LanguageModelToolExtensionSource(source.extensionId.value, source.label);
        } else {
            return undefined;
        }
    }
};

export const LanguageModelToolResult = {
    to(this: void, result: IToolResult): vscode.ExtendedLanguageModelToolResult {
        const toolResult = new types.LanguageModelToolResult(
            result.content.map((item) => {
                if (item.kind === 'text') {
                    return new types.LanguageModelTextPart(item.value, item.audience);
                } else if (item.kind === 'data') {
                    return new types.LanguageModelDataPart(item.value.data.buffer, item.value.mimeType, item.audience);
                } else {
                    return new types.LanguageModelPromptTsxPart(item.value);
                }
            })
        ) as vscode.ExtendedLanguageModelToolResult;
        if (result.toolMetadata !== undefined) {
            toolResult.toolMetadata = result.toolMetadata;
        }
        if (result.toolResultError) {
            toolResult.hasError = !!result.toolResultError;
        }
        return toolResult;
    },

    from(
        this: void,
        result: vscode.ExtendedLanguageModelToolResult2,
        extension: IExtensionDescription
    ): Dto<IToolResult> | SerializableObjectWithBuffers<Dto<IToolResult>> {
        if (result.toolResultMessage) {
            checkProposedApiEnabled(extension, 'chatParticipantPrivate');
        }

        const checkAudienceApi = (item: LanguageModelTextPart | LanguageModelDataPart) => {
            if (item.audience) {
                checkProposedApiEnabled(extension, 'languageModelToolResultAudience');
            }
        };

        let hasBuffers = false;
        let detailsDto: Dto<
            Array<URI | languages.Location> | IToolResultInputOutputDetails | IToolResultOutputDetails | undefined
        > = undefined;
        if (Array.isArray(result.toolResultDetails)) {
            detailsDto = result.toolResultDetails?.map((detail) => {
                return URI.isUri(detail) ? detail : Location.from(detail as vscode.Location);
            });
        } else {
            if (result.toolResultDetails2) {
                detailsDto = {
                    output: {
                        type: 'data',
                        mimeType: (result.toolResultDetails2 as vscode.ToolResultDataOutput).mime,
                        value: VSBuffer.wrap((result.toolResultDetails2 as vscode.ToolResultDataOutput).value)
                    }
                } satisfies IToolResultOutputDetails;
                hasBuffers = true;
            }
        }

        const dto: Dto<IToolResult> = {
            content: result.content.map((item) => {
                if (item instanceof types.LanguageModelTextPart) {
                    checkAudienceApi(item);
                    return { kind: 'text', value: item.value, audience: item.audience };
                } else if (item instanceof types.LanguageModelPromptTsxPart) {
                    return { kind: 'promptTsx', value: item.value };
                } else if (item instanceof types.LanguageModelDataPart) {
                    checkAudienceApi(item);
                    hasBuffers = true;
                    return {
                        kind: 'data',
                        value: { mimeType: item.mimeType, data: VSBuffer.wrap(item.data) },
                        audience: item.audience
                    };
                } else {
                    throw new Error('Unknown LanguageModelToolResult part type');
                }
            }),
            toolResultMessage: MarkdownString.fromStrict(result.toolResultMessage),
            toolResultDetails: detailsDto,
            toolMetadata: result.toolMetadata,
            toolResultError: result.hasError
        };

        return hasBuffers ? new SerializableObjectWithBuffers(dto) : dto;
    }
};

export const IconPath = (() => {
    function fromThemeIcon(iconPath: vscode.ThemeIcon): languages.IconPath {
        return iconPath;
    }

    /**
     * Converts a {@link vscode.IconPath} to an {@link extHostProtocol.IconPathDto}.
     * @note This function will tolerate strings specified instead of URIs in IconPath for historical reasons.
     * Such strings are treated as file paths and converted using {@link URI.file} function, not {@link URI.from}.
     * See https://github.com/microsoft/vscode/issues/110432#issuecomment-726144556 for context.
     */
    function from(value: undefined): undefined;
    function from(
        value: vscode.IconPath | string | { dark: string | vscode.Uri; light?: string | vscode.Uri }
    ): extHostProtocol.IconPathDto;
    function from(value: vscode.IconPath | undefined): extHostProtocol.IconPathDto | undefined;
    function from(value: unknown): extHostProtocol.IconPathDto | undefined;
    function from(value: unknown): extHostProtocol.IconPathDto | undefined {
        if (!value) {
            return undefined;
        } else if (ThemeIcon.isThemeIcon(value)) {
            return value;
        } else if (URI.isUri(value)) {
            return value;
        } else if (typeof value === 'string') {
            return URI.file(value);
        } else if (typeof value === 'object' && value !== null && 'dark' in value) {
            const dark = typeof value.dark === 'string' ? URI.file(value.dark) : value.dark;
            const light =
                'light' in value ? (typeof value.light === 'string' ? URI.file(value.light) : value.light) : undefined;
            return !URI.isUri(dark) ? undefined : { dark, light: URI.isUri(light) ? light : dark };
        } else {
            return undefined;
        }
    }

    /**
     * Converts a {@link extHostProtocol.IconPathDto} to a {@link vscode.IconPath}.
     * @note This is a strict conversion and we assume types are correct in this case.
     */
    function to(value: undefined): undefined;
    function to(value: extHostProtocol.IconPathDto): vscode.IconPath;
    function to(value: extHostProtocol.IconPathDto | undefined): vscode.IconPath | undefined;
    function to(value: extHostProtocol.IconPathDto | undefined): vscode.IconPath | undefined {
        if (!value) {
            return undefined;
        } else if (ThemeIcon.isThemeIcon(value)) {
            return value;
        } else if (isUriComponents(value)) {
            return URI.revive(value);
        } else {
            const icon = value;
            return { light: URI.revive(icon.light), dark: URI.revive(icon.dark) };
        }
    }
    return { fromThemeIcon, from, to };
})();

export const AiSettingsSearch = (() => {
    function fromSettingsSearchResult(result: vscode.SettingsSearchResult): AiSettingsSearchResult {
        return { query: result.query, kind: fromSettingsSearchResultKind(result.kind), settings: result.settings };
    }

    function fromSettingsSearchResultKind(kind: types.SettingsSearchResultKind): AiSettingsSearchResultKind {
        switch (kind) {
            case types.SettingsSearchResultKind.EMBEDDED:
                return AiSettingsSearchResultKind.EMBEDDED;
            case types.SettingsSearchResultKind.LLM_RANKED:
                return AiSettingsSearchResultKind.LLM_RANKED;
            case types.SettingsSearchResultKind.CANCELED:
                return AiSettingsSearchResultKind.CANCELED;
            default:
                throw new Error('Unknown AiSettingsSearchResultKind');
        }
    }
    return { fromSettingsSearchResult };
})();

export const McpServerDefinition = (() => {
    function isHttpConfig(candidate: vscode.McpServerDefinition): candidate is vscode.McpHttpServerDefinition {
        return !!(candidate as vscode.McpHttpServerDefinition).uri;
    }

    function from(item: vscode.McpServerDefinition): McpServerLaunch.Serialized {
        return McpServerLaunch.toSerialized(
            isHttpConfig(item)
                ? {
                      type: McpServerTransportType.HTTP,
                      uri: item.uri,
                      headers: Object.entries(item.headers),
                      authentication: (item as vscode.McpHttpServerDefinition2).authentication
                          ? {
                                providerId: (item as vscode.McpHttpServerDefinition2).authentication!.providerId,
                                scopes: (item as vscode.McpHttpServerDefinition2).authentication!.scopes
                            }
                          : undefined
                  }
                : {
                      type: McpServerTransportType.Stdio,
                      cwd: item.cwd?.fsPath,
                      args: item.args,
                      command: item.command,
                      env: item.env,
                      envFile: undefined,
                      sandbox: undefined
                  }
        );
    }

    /** Converts from the IPC DTO to the API type. */
    function to(dto: McpServerDefinitionType.Serialized): vscode.McpServerDefinition {
        const launch = McpServerLaunch.fromSerialized(dto.launch);
        if (launch.type === McpServerTransportType.HTTP) {
            return new types.McpHttpServerDefinition(
                dto.label,
                launch.uri,
                Object.fromEntries(launch.headers),
                dto.cacheNonce === '$$NONE' ? undefined : dto.cacheNonce
            );
        } else {
            const result = new types.McpStdioServerDefinition(
                dto.label,
                launch.command,
                [...launch.args],
                Object.fromEntries(
                    Object.entries(launch.env).map(([key, value]) => [key, value === null ? null : String(value)])
                ),
                dto.cacheNonce === '$$NONE' ? undefined : dto.cacheNonce
            );
            if (launch.cwd) {
                result.cwd = URI.file(launch.cwd);
            }
            return result;
        }
    }
    return { from, to };
})();

export const SourceControlInputBoxValidationType = {
    from(this: void, type: types.SourceControlInputBoxValidationType): InputValidationType {
        switch (type) {
            case types.SourceControlInputBoxValidationType.Error:
                return InputValidationType.Error;
            case types.SourceControlInputBoxValidationType.Warning:
                return InputValidationType.Warning;
            case types.SourceControlInputBoxValidationType.Information:
                return InputValidationType.Information;
            default:
                throw new Error('Unknown SourceControlInputBoxValidationType');
        }
    }
};

export const ChatRequestHooksConverter = {
    to(this: void, hooks: ChatRequestHooks): vscode.ChatRequestHooks {
        const result: Record<string, vscode.ChatHookCommand[]> = {};
        for (const [hookType, commands] of Object.entries(hooks)) {
            if (!commands || commands.length === 0) {
                continue;
            }
            const converted: vscode.ChatHookCommand[] = [];
            for (const cmd of commands) {
                const resolved = ChatHookCommand.to(cmd);
                if (resolved) {
                    converted.push(resolved);
                }
            }
            if (converted.length > 0) {
                result[hookType] = converted;
            }
        }
        return result;
    }
};

export const ChatHookCommand = {
    to(this: void, hook: IParsedHookCommand): vscode.ChatHookCommand | undefined {
        const command = resolveEffectiveCommand(hook, OS);
        if (!command) {
            return undefined;
        }
        return { command, cwd: hook.cwd, env: hook.env, timeout: hook.timeout };
    }
};

export const ChatSessionItem = (() => {
    function convertStatus(status: types.ChatSessionStatus | undefined): ChatSessionStatus | undefined {
        if (status === undefined) {
            return undefined;
        }

        switch (status) {
            case types.ChatSessionStatus.Failed:
                return ChatSessionStatus.Failed;
            case types.ChatSessionStatus.Completed:
                return ChatSessionStatus.Completed;
            case types.ChatSessionStatus.InProgress:
                return ChatSessionStatus.InProgress;
            case types.ChatSessionStatus.NeedsInput:
                return ChatSessionStatus.NeedsInput;
            default:
                return undefined;
        }
    }

    function from(sessionContent: vscode.ChatSessionItem): Dto<IChatSessionItem> {
        // Support both new (created, lastRequestStarted, lastRequestEnded) and old (startTime, endTime) timing properties
        const timing = sessionContent.timing;
        const created = timing?.created ?? timing?.startTime ?? 0;
        const lastRequestStarted = timing?.lastRequestStarted ?? timing?.startTime;
        const lastRequestEnded = timing?.lastRequestEnded ?? timing?.endTime;

        return {
            resource: sessionContent.resource,
            label: sessionContent.label,
            description: sessionContent.description ? MarkdownString.from(sessionContent.description) : undefined,
            badge: sessionContent.badge ? MarkdownString.from(sessionContent.badge) : undefined,
            status: convertStatus(sessionContent.status),
            archived: sessionContent.archived,
            tooltip: MarkdownString.fromStrict(sessionContent.tooltip),
            timing: { created, lastRequestStarted, lastRequestEnded },
            changes: sessionContent.changes instanceof Array ? sessionContent.changes : undefined,
            metadata: sessionContent.metadata,
            legacyResource: sessionContent.legacyResource
        };
    }
    return { from };
})();
