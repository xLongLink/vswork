/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';

import { IAgentModelRouterRoute } from '@vswork/agents/common/meta/agentModelMeta.js';
import { ModelRouterSwitching } from '@vswork/agents/common/modelRouter.js';
import { mainWindow } from '@vswork/core/browser/window.js';
import { asPromise } from '@vswork/core/common/async.js';
import { toDisposable } from '@vswork/core/common/lifecycle.js';
import { URI } from '@vswork/core/common/uri.js';
import { upcastPartial } from '@vswork/core/tests/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '@vswork/core/tests/common/utils.js';
import { IResourceEditorInput } from '@vswork/platform/editor/common/editor.js';
import { IHoverService } from '@vswork/platform/hover/browser/hover.js';
import { ILabelService } from '@vswork/platform/label/common/label.js';
import { IOpenerService } from '@vswork/platform/opener/common/opener.js';
import { NullHoverService } from '@vswork/platform/tests/hover/browser/nullHoverService.js';
import { TestInstantiationService } from '@vswork/platform/tests/instantiation/common/instantiationServiceMock.js';
import { NullOpenerService } from '@vswork/platform/tests/opener/common/nullOpenerService.js';

import { ModelRouterDetails } from '../../../../../../../src/contrib/chat/browser/widget/input/modelPicker/modelPickerRouterDetails.js';
import { IEditorService } from '../../../../../../../src/services/editor/common/editorService.js';

suite('ModelRouterDetails', () => {
    const disposables = ensureNoDisposablesAreLeakedInTestSuite();
    const file = URI.file('/routers/daily.model-router.yaml');

    function render(
        routes: readonly IAgentModelRouterRoute[],
        switching?: ModelRouterSwitching,
        canEditRouter = false
    ) {
        const events: (string | IResourceEditorInput)[] = [];
        const instantiationService = disposables.add(new TestInstantiationService());
        instantiationService.set(IHoverService, NullHoverService);
        instantiationService.set(IOpenerService, NullOpenerService);
        instantiationService.set(
            ILabelService,
            upcastPartial<ILabelService>({ getUriLabel: (resource) => `~${resource.path}` })
        );
        instantiationService.stub(IEditorService, {}, 'openEditor', (input: IResourceEditorInput) =>
            asPromise(() => {
                events.push(input);
                return undefined;
            })
        );
        const card = mainWindow.document.body.appendChild(mainWindow.document.createElement('div'));
        disposables.add(toDisposable(() => card.remove()));
        disposables.add(
            instantiationService.createInstance(ModelRouterDetails, card, {
                routes,
                switching,
                definitionFile: file,
                editRouter: canEditRouter ? () => events.push('edit router') : undefined,
                onWillOpenDefinitionFile: () => events.push('close picker')
            })
        );
        return { card, events };
    }

    function snapshot({ card, events }: ReturnType<typeof render>) {
        const text = (row: Element, part: string) => row.querySelector(`.chat-model-card-route-${part}`)?.textContent;
        return {
            sections: Array.from(card.querySelectorAll('.chat-model-card-section-heading'), (heading) =>
                Array.from(heading.children, (part) => part.textContent).join(': ')
            ),
            routes: Array.from(card.querySelectorAll('.chat-model-card-route'), (row) => ({
                name: text(row, 'name'),
                model: text(row, 'model'),
                settings: text(row, 'settings')
            })),
            explanations: Array.from(card.querySelectorAll('[aria-description]'), (element) =>
                element.getAttribute('aria-description')
            ),
            events
        };
    }

    test(`lists each route as the picker's list shows a model, marks the default one, says whether the router switches, and opens its file`, () => {
        const routes: IAgentModelRouterRoute[] = [
            { name: 'build', model: 'Claude Opus 5.5', effort: 'high', contextTokens: 1_000_000 },
            { name: 'quick', model: 'Claude Haiku 5.5' },
            { model: 'GPT-6.1 Sol', effort: 'auto' }
        ];
        const routed = render(routes, 'auto');
        const link = routed.card.querySelector<HTMLElement>('.chat-model-card-definition-file a');
        link?.click();
        // One route is not a default, and a router with errors has none to list.
        const single = render([{ model: 'Claude Opus 5.5', effort: 'high' }]);
        const keepsItsRoute = snapshot(render(routes, 'first-turn'));
        assert.deepStrictEqual(
            {
                routed: snapshot(routed),
                link: link?.textContent,
                keepsItsRoute: { sections: keepsItsRoute.sections, explanation: keepsItsRoute.explanations.at(-1) },
                single: snapshot(single),
                invalid: snapshot(render([]))
            },
            {
                routed: {
                    sections: ['Routes', 'Route switching: On'],
                    routes: [
                        { name: 'build (default)', model: 'Claude Opus 5.5', settings: 'High \u00b7 1M' },
                        { name: 'quick', model: 'Claude Haiku 5.5', settings: undefined },
                        { name: undefined, model: 'GPT-6.1 Sol', settings: 'Auto effort' }
                    ],
                    explanations: [
                        'Used when no route clearly fits.',
                        'The router picks the reasoning effort when it picks this route.',
                        'A chat moves to another route when a message starts other work, which resets the prompt cache when the model changes.'
                    ],
                    events: ['close picker', { resource: file }]
                },
                link: 'daily.model-router.yaml',
                keepsItsRoute: {
                    sections: ['Routes', 'Route switching: Off'],
                    explanation: 'A chat keeps the route picked for its first message.'
                },
                single: {
                    sections: ['Routes'],
                    routes: [{ name: undefined, model: 'Claude Opus 5.5', settings: 'High' }],
                    explanations: [],
                    events: []
                },
                invalid: { sections: [], routes: [], explanations: [], events: [] }
            }
        );
    });

    test('links to where the router is changed rather than to its file, when the picker can open it there', () => {
        const { card, events } = render([{ model: 'Claude Opus 5.5' }], undefined, true);
        const link = card.querySelector<HTMLElement>('.chat-model-card-definition-file a');
        link?.click();
        assert.deepStrictEqual(
            { link: link?.textContent, events },
            { link: 'Edit Router', events: ['close picker', 'edit router'] }
        );
    });
});
