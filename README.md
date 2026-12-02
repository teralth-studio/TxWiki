# TxWiki

## Passkeys

Users can manage passkeys in **My account → Security** and choose **Sign in with a passkey** at login. A verified passkey does not require an additional 2FA code; password and OAuth sign-ins still require 2FA when enabled. Set `BASE_URL` to the canonical HTTPS address. See [passkey setup and security](docs/passkeys.md).

## Rich text editing (UPDATE 10)

Install dependencies with `npm ci`, then run `npm run build:assets`. This copies
TinyMCE Community 8.11.0 and all its local resources into
`public/vendor/tinymce/8.11.0/`. No Tiny Cloud account, CDN, API key or premium
plugin is used. Readers do not load the editor runtime.

Authorized authors use **Edit / View** exclusively inside the administration
panel. Page settings are integrated above the rich-text editor. Editing uses `/admin/pages/edit/:id?space=...`; new pages
use `/admin/pages/new?space=...`, including on empty wikis. Public articles never
show editing tabs or initialize TinyMCE, even for administrators. The integrated
settings retain language, title, icon/brand, type, category, tags, WIP and redirect destination.
Revision history, draft/publication actions, Markdown import and public-styled
preview remain connected to the existing endpoints. WIP settings use the same
editor integration.

`public/wiki-editor-config.js` is the central toolbar/plugin/HTML configuration.
`public/wiki-editor.js` owns the lazy runtime loader, native TinyMCE dialogs,
plugin setup, floating toolbar and fullscreen lifecycle.
The toolbar automatically stays at the top while scrolling and docks again
when its original location is visible. It has no drag handle or manual position
controls. Escape leaves fullscreen and restores the layout.
UI strings use the existing `/languages` dictionaries, with English fallback.

Existing content retains its current HTML/legacy codec; no database conversion
is run. Server sanitation remains authoritative for saves, responses and
preview. Authorized internal notes remain available to permitted authors and
are stripped server-side from public responses. Source-code and note
permissions default to administrators.

The mandatory blocks are implemented as local modules under
`public/wiki-editor/plugins/`: fixed/custom callouts, nested spoilers, link
cards and grids, code files with tabs and download/copy controls, and API
endpoints with local OpenAPI/Swagger JSON/YAML import. Public headings use stable
Unicode-aware IDs and section-link controls. The embedded Editor/Preview tabs
share public styles through an isolated Shadow DOM region, retain the TinyMCE
instance and history, and work in all three configured browser engines.

See [block configuration, extension points and implementation decisions](docs/editor-blocks.md).
The pinned, locally bundled `yaml` parser is ISC licensed; its notice is shipped
under `public/vendor/yaml/`. It does not fetch remote references or accept YAML
aliases. API descriptions are escaped text. The shared production HTML policy
is `scripts/page-html-policy.js`; block metadata validators live in
`public/wiki-block-schema.js` and are shared with the browser.

### Licensing

TxWiki's original code retains its MIT notice. TinyMCE is a separate GPL-2.0-or-later
dependency, initialized with `license_key: 'gpl'`; its notices ship in the vendor
directory. Distributors must comply with its GPL terms and evaluate the license
obligations of the combined distribution. This integration does not relicense
the existing repository or grant a commercial TinyMCE license. Corresponding
TinyMCE source is available from [the upstream repository](https://github.com/tinymce/tinymce)
and its versioned npm package. No premium TinyMCE plugins are included.

### Additional blocks and tools

The remaining integration includes steps, badges, live page embeds, file trees,
diagrams, timelines, FAQ, tabs and columns, galleries, attachments, image tools,
iframes, math, countdowns, variables, glossary terms, checklists and internal
notes. CodeMirror source review, Markdown conversion, accessibility/link checks,
block tools, autosave and public Previous/Next navigation are included.

Heavy libraries load on demand from local assets. See the
[implementation guide](docs/editor-update10.md) for setup, configuration,
module inventory, migration, extension points and license details. The earlier
[mandatory-block checkpoint](docs/editor-blocks.md) remains as historical design
documentation; the current guide supersedes its pending-phase notes.

### Checks

Run `npm test` for unit tests, `npm run test:editor` for the editor/security
browser suite, or `npm run test:all` to build assets and run all unit and browser
tests. Targeted scripts include `test:functional`, `test:security`, `test:a11y`
and `test:visual`. Playwright checks Chromium, Firefox and WebKit.

See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for actual results and remaining
environment checks, and [SECURITY.md](SECURITY.md) for responsible reporting.
