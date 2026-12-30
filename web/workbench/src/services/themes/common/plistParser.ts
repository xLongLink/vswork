/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const enum ChCode {
    BOM = 65279,

    SPACE = 32,
    TAB = 9,
    CARRIAGE_RETURN = 13,
    LINE_FEED = 10,

    SLASH = 47,

    LESS_THAN = 60,
    QUESTION_MARK = 63,
    EXCLAMATION_MARK = 33
}

type Container = Record<string, unknown> | unknown[];
/**
 * A very fast plist parser
 */
export function parse(content: string): unknown {
    return _parse(content, null, null);
}

function _parse(content: string, filename: string | null, locationKeyName: string | null): unknown {
    const len = content.length;

    let pos = 0;
    let line = 1;
    let char = 0;

    // Skip UTF8 BOM
    if (len > 0 && content[0] === '\uFEFF') {
        pos = 1;
    }

    function advancePosBy(by: number): void {
        if (locationKeyName === null) {
            pos = pos + by;
        } else {
            while (by > 0) {
                const chCode: ChCode = content.charCodeAt(pos);
                if (chCode === ChCode.LINE_FEED) {
                    pos++;
                    line++;
                    char = 0;
                } else {
                    pos++;
                    char++;
                }
                by--;
            }
        }
    }
    function advancePosTo(to: number): void {
        if (locationKeyName === null) {
            pos = to;
        } else {
            advancePosBy(to - pos);
        }
    }

    function skipWhitespace(): void {
        while (pos < len) {
            const chCode: ChCode = content.charCodeAt(pos);
            if (
                chCode !== ChCode.SPACE &&
                chCode !== ChCode.TAB &&
                chCode !== ChCode.CARRIAGE_RETURN &&
                chCode !== ChCode.LINE_FEED
            ) {
                break;
            }
            advancePosBy(1);
        }
    }

    function advanceIfStartsWith(str: string): boolean {
        if (content.substr(pos, str.length) === str) {
            advancePosBy(str.length);
            return true;
        }
        return false;
    }

    function advanceUntil(str: string): void {
        const nextOccurence = content.indexOf(str, pos);
        if (nextOccurence !== -1) {
            advancePosTo(nextOccurence + str.length);
        } else {
            // EOF
            advancePosTo(len);
        }
    }

    function captureUntil(str: string): string {
        const nextOccurence = content.indexOf(str, pos);
        if (nextOccurence !== -1) {
            const r = content.substring(pos, nextOccurence);
            advancePosTo(nextOccurence + str.length);
            return r;
        } else {
            // EOF
            const r = content.substr(pos);
            advancePosTo(len);
            return r;
        }
    }

    let root: unknown = null;
    let current: Container | undefined;
    const stack: Container[] = [];
    let curKey: string | null = null;

    function fail(msg: string): void {
        throw new Error('Near offset ' + pos + ': ' + msg + ' ~~~' + content.substr(pos, 50) + '~~~');
    }

    function acceptValue(value: unknown) {
        if (!current) {
            root = value;
        } else if (Array.isArray(current)) {
            current.push(value);
        } else {
            if (curKey === null) return fail('missing <key>');
            current[curKey] = value;
            curKey = null;
        }
    }

    function enter(container: Container) {
        acceptValue(container);
        if (current) stack.push(current);
        current = container;
    }

    function enterDict() {
        const dict: Record<string, unknown> = {};
        if (locationKeyName !== null) dict[locationKeyName] = { filename, line, char };
        enter(dict);
    }

    function leaveDict() {
        if (!current || Array.isArray(current)) return fail('unexpected </dict>');
        current = stack.pop();
    }

    function leaveArray() {
        if (!Array.isArray(current)) return fail('unexpected </array>');
        current = stack.pop();
    }

    function acceptKey(val: string) {
        if (!current || Array.isArray(current)) return fail('unexpected <key>');
        if (curKey !== null) return fail('too many <key>');
        curKey = val;
    }

    function acceptReal(val: number) {
        if (isNaN(val)) return fail('cannot parse float');
        acceptValue(val);
    }

    function acceptInteger(val: number) {
        if (isNaN(val)) return fail('cannot parse integer');
        acceptValue(val);
    }

    function escapeVal(str: string): string {
        return str
            .replace(/&#([0-9]+);/g, function (_: string, m0: string) {
                return String.fromCodePoint(parseInt(m0, 10));
            })
            .replace(/&#x([0-9a-f]+);/g, function (_: string, m0: string) {
                return String.fromCodePoint(parseInt(m0, 16));
            })
            .replace(/&amp;|&lt;|&gt;|&quot;|&apos;/g, function (_: string) {
                switch (_) {
                    case '&amp;':
                        return '&';
                    case '&lt;':
                        return '<';
                    case '&gt;':
                        return '>';
                    case '&quot;':
                        return '"';
                    case '&apos;':
                        return `'`;
                }
                return _;
            });
    }

    interface IParsedTag {
        name: string;
        isClosed: boolean;
    }

    function parseOpenTag(): IParsedTag {
        let r = captureUntil('>');
        let isClosed = false;
        if (r.endsWith('/')) {
            isClosed = true;
            r = r.substring(0, r.length - 1);
        }

        return { name: r.trim(), isClosed: isClosed };
    }

    function parseTagValue(tag: IParsedTag): string {
        if (tag.isClosed) {
            return '';
        }
        const val = captureUntil('</');
        advanceUntil('>');
        return escapeVal(val);
    }

    while (pos < len) {
        skipWhitespace();
        if (pos >= len) {
            break;
        }

        const chCode: ChCode = content.charCodeAt(pos);
        advancePosBy(1);
        if (chCode !== ChCode.LESS_THAN) {
            return fail('expected <');
        }

        if (pos >= len) {
            return fail('unexpected end of input');
        }

        const peekChCode: ChCode = content.charCodeAt(pos);

        if (peekChCode === ChCode.QUESTION_MARK) {
            advancePosBy(1);
            advanceUntil('?>');
            continue;
        }

        if (peekChCode === ChCode.EXCLAMATION_MARK) {
            advancePosBy(1);

            if (advanceIfStartsWith('--')) {
                advanceUntil('-->');
                continue;
            }

            advanceUntil('>');
            continue;
        }

        if (peekChCode === ChCode.SLASH) {
            advancePosBy(1);
            skipWhitespace();

            if (advanceIfStartsWith('plist')) {
                advanceUntil('>');
                continue;
            }

            if (advanceIfStartsWith('dict')) {
                advanceUntil('>');
                leaveDict();
                continue;
            }

            if (advanceIfStartsWith('array')) {
                advanceUntil('>');
                leaveArray();
                continue;
            }

            return fail('unexpected closed tag');
        }

        const tag = parseOpenTag();

        switch (tag.name) {
            case 'dict':
                enterDict();
                if (tag.isClosed) {
                    leaveDict();
                }
                continue;

            case 'array':
                enter([]);
                if (tag.isClosed) {
                    leaveArray();
                }
                continue;

            case 'key':
                acceptKey(parseTagValue(tag));
                continue;

            case 'string':
                acceptValue(parseTagValue(tag));
                continue;

            case 'real':
                acceptReal(parseFloat(parseTagValue(tag)));
                continue;

            case 'integer':
                acceptInteger(parseInt(parseTagValue(tag), 10));
                continue;

            case 'date':
                acceptValue(new Date(parseTagValue(tag)));
                continue;

            case 'data':
                acceptValue(parseTagValue(tag));
                continue;

            case 'true':
                parseTagValue(tag);
                acceptValue(true);
                continue;

            case 'false':
                parseTagValue(tag);
                acceptValue(false);
                continue;
        }

        if (/^plist/.test(tag.name)) {
            continue;
        }

        return fail('unexpected opened tag ' + tag.name);
    }

    return current ?? root;
}
