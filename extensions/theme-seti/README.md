# theme-seti

This is an icon theme that uses the icons from [`seti-ui`](https://github.com/jesseweed/seti-ui).

## Updating icons

Run the [theme updater](build/update-icon-theme.mts) from `extensions/theme-seti`:

- For GitHub sources, run `pnpm run update --github`.
- For local sources, clone `seti-ui` beside the VSWork repository.
  Run `npm install` and `npm run prepublishOnly` in `seti-ui`.
  Then run `pnpm run update` in `extensions/theme-seti`.

The updater records the source commit in the theme and `LICENSE.txt`.

### Languages not shipped with `vscode`

Languages that are not shipped with `vscode` must be added to the `nonBuiltInLanguages` object inside of `update-icon-theme.mts`.

These should match [the file mapping in `seti-ui`](https://github.com/jesseweed/seti-ui/blob/master/styles/components/icons/mapping.less).

Please try and keep this list in alphabetical order! Thank you.

## Previewing icons

There is a [`./icons/preview.html`](./icons/preview.html) file that can be opened to see all of the icons included in the theme.
Note that to view this, it needs to be hosted by a web server.

When updating icons, it is always a good idea to make sure that they work properly by looking at this page.
When submitting a PR that updates these icons, a screenshot of the preview page should accompany it.
