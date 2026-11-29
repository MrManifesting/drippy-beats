# Contributing

Contributions are welcome.

## Ground rules

1. **License.** By contributing you agree that your code is licensed under **AGPL-3.0-or-later**. Keep the existing
   copyright headers and notices, and don't remove the openDAW attribution.
2. **Keep the engine untouched where possible.** Logic-style features belong in `packages/app/studio/src/ui/logic/`
   and nearby UI files. If a feature needs a change to the model or the engine (for example folder stacks or a track
   colour field), open an issue first and describe the schema change.
3. **Small, focused commits.** Upstream openDAW asks for small PRs, and we keep that style so that changes can still
   be sent upstream.
4. **Follow the existing code style.** That means TypeScript with no semicolons, 4-space indentation, double quotes,
   `namespace` modules, `Option` instead of `null`, the custom JSX runtime (`createElement` from `@opendaw/lib-jsx`),
   and component sass with the `component` root selector.
5. **All edits go through `project.editing.modify`,** so that undo works. Use one `modify` per user action.

## Workflow

```bash
git checkout -b my-feature
. ~/.cargo/env
npm run dev:studio                                  # https://localhost:8080
npx tsc --noEmit -p packages/app/studio             # type-check the studio
npm --workspace @opendaw/app-studio run build       # production build
npm test                                            # unit tests
npm run lint
```

If you change a library package (`packages/lib/*` or `packages/studio/*`), rebuild it with `npm run build` in that
package and restart the dev server.

## Checklist before opening a PR

- [ ] The app loads at https://localhost:8080 with no new console errors.
- [ ] A demo project plays (Demos → *Orange 3*).
- [ ] **Export → Mixdown** still produces a non-silent WAV.
- [ ] New shortcuts are listed in `GlobalShortcuts.ts` and in [keyboard-shortcuts.md](keyboard-shortcuts.md).
- [ ] The docs are updated (README feature list, the relevant `docs/drippy-beats/*.md`).

## Headless checks

The checks we run use Playwright with a local Chrome:

- launch with `--autoplay-policy=no-user-gesture-required` and `ignoreHTTPSErrors: true` for the self-signed certificate
- delete `window.showSaveFilePicker` in an init script, so that export falls back to a regular download
- load a demo and play it
- exercise the shortcuts
- export a mixdown and check its peak and RMS level

## Reporting bugs

Include your browser and OS, the steps to reproduce, and any console output. Bugs that also happen in upstream openDAW
(https://opendaw.studio) should be reported to [openDAW](https://github.com/andremichelle/openDAW/issues).
