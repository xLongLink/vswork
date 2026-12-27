/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/* eslint-disable no-restricted-globals */

import { bootstrapWindow, preloadGlobals } from '../../platform/window/electron-browser/bootstrapWindow.js';

(async function () {
	// Add a perf entry right from the top
	performance.mark('code/didStartRenderer');

	type INativeWindowConfiguration = import('../../platform/window/common/window.js').INativeWindowConfiguration;

	//#region Splash Screen

	function showSplash(configuration: INativeWindowConfiguration) {
		performance.mark('code/willShowPartsSplash');

		let data = configuration.partsSplash;
		if (data) {
			if (configuration.autoDetectHighContrast && configuration.colorScheme.highContrast) {
				if ((configuration.colorScheme.dark && data.baseTheme !== 'hc-black') || (!configuration.colorScheme.dark && data.baseTheme !== 'hc-light')) {
					data = undefined; // high contrast mode has been turned by the OS -> ignore stored colors and layouts
				}
			} else if (configuration.autoDetectColorScheme) {
				if ((configuration.colorScheme.dark && data.baseTheme !== 'vs-dark') || (!configuration.colorScheme.dark && data.baseTheme !== 'vs')) {
					data = undefined; // OS color scheme is tracked and has changed
				}
			}
		}

		// minimal color configuration (works with or without persisted data)
		let baseTheme = 'vs-dark';
		let shellBackground = '#1E1E1E';
		let shellForeground = '#CCCCCC';
		if (data) {
			baseTheme = data.baseTheme;
			shellBackground =
				data.baseTheme === 'vs'
					? (data.colorInfo.background ?? data.colorInfo.editorBackground)
					: (data.colorInfo.editorBackground ?? data.colorInfo.background);
			shellForeground = data.colorInfo.foreground ?? shellForeground;
		} else if (configuration.autoDetectHighContrast && configuration.colorScheme.highContrast) {
			if (configuration.colorScheme.dark) {
				baseTheme = 'hc-black';
				shellBackground = '#000000';
				shellForeground = '#FFFFFF';
			} else {
				baseTheme = 'hc-light';
				shellBackground = '#FFFFFF';
				shellForeground = '#000000';
			}
		} else if (configuration.autoDetectColorScheme) {
			if (configuration.colorScheme.dark) {
				baseTheme = 'vs-dark';
				shellBackground = '#1E1E1E';
				shellForeground = '#CCCCCC';
			} else {
				baseTheme = 'vs';
				shellBackground = '#F3F3F3';
				shellForeground = '#000000';
			}
		}

		// Apply base colors
		const style = document.createElement('style');
		style.className = 'initialShellColors';
		window.document.head.appendChild(style);
		style.textContent = `body { background-color: ${shellBackground}; color: ${shellForeground}; margin: 0; padding: 0; }`;

		// Set zoom level from splash data if available
		if (typeof data?.zoomLevel === 'number' && typeof preloadGlobals?.webFrame?.setZoomLevel === 'function') {
			preloadGlobals.webFrame.setZoomLevel(data.zoomLevel);
		}

		const splash = document.createElement('div');
		splash.id = 'monaco-parts-splash';
		splash.className = baseTheme ?? 'vs-dark';

		window.document.body.appendChild(splash);

		performance.mark('code/didShowPartsSplash');
	}

	//#endregion

	await bootstrapWindow(showSplash, baseUrl => {
		const workbenchUrl = baseUrl ? new URL('vs/sessions/sessions.desktop.main.js', baseUrl).href : './sessions.desktop.main.js';
		return import(workbenchUrl);
	});
})();
