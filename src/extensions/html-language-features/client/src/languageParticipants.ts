/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event, EventEmitter, extensions } from 'vscode';

export function getHtmlContributions(manifest: unknown) {
    if (manifest && typeof manifest === 'object' && 'contributes' in manifest) {
        const { contributes } = manifest;
        if (contributes && typeof contributes === 'object') return contributes;
    }
    return {};
}

export interface LanguageParticipants {
    readonly onDidChange: Event<void>;
    readonly documentSelector: string[];
    hasLanguage(languageId: string): boolean;
    useAutoInsert(languageId: string): boolean;
    dispose(): void;
}

export function getLanguageParticipants(): LanguageParticipants {
    const onDidChangeEmmiter = new EventEmitter<void>();
    let languages = new Set<string>();
    let autoInsert = new Set<string>();

    function update() {
        const oldLanguages = languages;
        const oldAutoInsert = autoInsert;

        languages = new Set();
        languages.add('html');
        autoInsert = new Set();
        autoInsert.add('html');

        for (const extension of extensions.allAcrossExtensionHosts) {
            const contributions = getHtmlContributions(extension.packageJSON);
            if (!('htmlLanguageParticipants' in contributions)) continue;
            const htmlLanguageParticipants = contributions.htmlLanguageParticipants;
            if (!Array.isArray(htmlLanguageParticipants)) continue;
            const participants: unknown[] = htmlLanguageParticipants;
            for (const participant of participants) {
                if (
                    !participant ||
                    typeof participant !== 'object' ||
                    !('languageId' in participant) ||
                    typeof participant.languageId !== 'string'
                ) {
                    continue;
                }
                languages.add(participant.languageId);
                if (!('autoInsert' in participant) || participant.autoInsert !== false) {
                    autoInsert.add(participant.languageId);
                }
            }
        }
        return !isEqualSet(languages, oldLanguages) || !isEqualSet(autoInsert, oldAutoInsert);
    }
    update();

    const changeListener = extensions.onDidChange((_) => {
        if (update()) {
            onDidChangeEmmiter.fire();
        }
    });

    return {
        onDidChange: onDidChangeEmmiter.event,
        get documentSelector() {
            return Array.from(languages);
        },
        hasLanguage(languageId: string) {
            return languages.has(languageId);
        },
        useAutoInsert(languageId: string) {
            return autoInsert.has(languageId);
        },
        dispose() {
            changeListener.dispose();
        }
    };
}

function isEqualSet<T>(s1: Set<T>, s2: Set<T>) {
    if (s1.size !== s2.size) {
        return false;
    }
    for (const e of s1) {
        if (!s2.has(e)) {
            return false;
        }
    }
    return true;
}
