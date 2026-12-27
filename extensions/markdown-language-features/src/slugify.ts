/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { slug } from 'github-slugger';
import type { ISlug, ISlugifier } from 'vscode-markdown-languageservice';

export type { ISlugifier };
export type SlugBuilder = ReturnType<ISlugifier['createBuilder']>;

class GithubSlug implements ISlug {
	public constructor(public readonly value: string) { }

	public equals(other: ISlug): boolean {
		return other instanceof GithubSlug && this.value.toLowerCase() === other.value.toLowerCase();
	}
}

export const githubSlugifier: ISlugifier = {
	fromHeading(heading: string): ISlug {
		return new GithubSlug(slug(heading.trim()).replace(/\s/g, '-'));
	},

	fromFragment(fragmentText: string): ISlug {
		return new GithubSlug(fragmentText.toLowerCase());
	},

	createBuilder() {
		const counts = new Map<string, number>();
		return {
			add: (heading: string): ISlug => {
				const headingSlug = this.fromHeading(heading);
				const count = counts.get(headingSlug.value) ?? 0;
				counts.set(headingSlug.value, count + 1);
				return count ? this.fromHeading(`${headingSlug.value}-${count}`) : headingSlug;
			}
		};
	}
};
