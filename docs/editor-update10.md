# UPDATE 10: editor integration

The integration uses the local TinyMCE Community runtime throughout page editing
and maintenance-content settings. Readers keep the wiki's public layout and do
not download TinyMCE, CodeMirror or Prettier. No cloud editor or premium plugin
is required.

## Setup and configuration

Run `npm ci` and `npm run build:assets`. Start the application normally. Existing
installations automatically create `page_attachments` through schema repair;
the SQL migration is also included for the signed updater. Database backups
include attachments and revision records. The build refreshes the editable
`themes/default.zip` reference; the built-in Default theme remains internal.

| File | Purpose |
| --- | --- |
| `public/wiki-editor-config.js` | Toolbar, native/custom plugin lists, HTML and code-file options. |
| `public/wiki-editor-settings.js` | Source and note roles, iframe hosts, copy defaults, typography, optional PlantUML and endpoint configuration. |
| `public/wiki-editor.js` | Lazy loading, TinyMCE lifecycle, theme and automatically pinned toolbar. |
| `public/wiki-editor/plugins/` | Separate modules for blocks and editor tools. |
| `public/wiki-block-schema.js` | Shared metadata validation and stable heading/block IDs. |
| `public/wiki-blocks.js`, `public/wiki-blocks-extra.js`, `public/wiki-blocks.css` | Public and Preview rendering and interactions. |
| `scripts/editor-content.js`, `scripts/page-html-policy.js` | Authoritative HTML sanitation, note preservation and role-sensitive publication. |
| `scripts/editor-routes.js` | Metadata, source review, Markdown conversion, link checking and live page embeds. |
| `scripts/editor-attachments.js` | Bounded uploads, persistent storage and authorized downloads. |
| `scripts/editor-link-checker.js`, `scripts/editor-diagrams.js` | SSRF-resistant network helpers and optional diagram service. |
| `scripts/assets/editor-*-entry.js`, `scripts/build-assets.js`, `scripts/public-scripts.js` | Build-time module sources and static delivery; production installs ship the generated local bundles. |
| `scripts/migrate-editor-html.js` | Explicit export normalization without modifying the live database. |
| `schema.sql`, `schema.sqlite.sql`, `migrations/20261129-editor-attachments.sql`, `server.js` | Schema repair, save/revision/privacy integration, CSP and backup integration. |
| `languages/language_*.json`, `public/index.html`, `public/app.js` | Interface integration and English translation fallback. |
| `tests/e2e/`, `tests/security/`, `tests/unit/editor-*.test.js` | Functional, adversarial, accessibility and visual regression coverage. |

The source-code and internal-note defaults are administrator-only. Changing a
role in the database affects subsequent requests; the browser's capability
flags cannot grant access. Keep `iframe.mode: 'allowlist'` for normal use. Hosts
are exact HTTPS hostnames, without wildcards, credentials or alternate ports.
The server generates `frame-src` from that policy. Restart after changing
server-side configuration. No advanced sandbox relaxation is exposed; all
embeds retain the mandatory sandbox.

PlantUML is disabled unless an owner configures an HTTPS service they control.
Its address must resolve publicly; preprocessor functions, remote resources and
file includes are refused. Mermaid renders locally with strict security and
Dagre layouts. Its optional ELK engine is deliberately excluded from the build.

## Editing workflow

Authorized authors use **Edit / View** exclusively in the administration shell.
Page settings are integrated above the rich-text editor. Edit routes use `/admin/pages/edit/:id?space=...` and
creation uses `/admin/pages/new?space=...`. Public wiki routes never display
these controls or load the editor. Obsolete public `?tab=edit` links show the
public article and remove the obsolete query. The integrated settings contain the
language, title, branding, page type, category, tags, WIP and redirect fields. Save/draft,
history and Markdown controls remain available. Saves keep the integrated
editor open. Leaving with unsaved changes requires confirmation.

The native File/Edit/View/Insert/Format/Tools/Table/Help menubar sits above
a compact toolbar. Native overflow reveals additional tools via the three-dot
button, including on mobile. Action buttons have a separate, spaced footer;
mobile uses a two-column grid. The editor outline remains in the admin layout.
Font sizes and line spacing use server-validated bounded values. TinyMCE supplies
formatting, lists, tables, links, images, media, find/replace,
special characters, emoji, undo/redo and contextual tools. Custom modules add
callouts, spoilers, cards/grids, code files, API/OpenAPI blocks, steps, badges,
live page embeds, file trees, diagrams, changelogs, FAQ, synced tabs, columns,
galleries/carousels, attachments, before/after images, hotspots, iframes, math,
countdowns, copyable text, variables, glossary terms, reader checklists and
authorized internal notes. Ordinary images use the shared lightbox.

The source dialog loads CodeMirror on demand. Prettier also loads on demand;
formatting is one undo operation. Source preferences are scoped per user.
Saving runs server sanitation and asks the author to review removed content
before applying it. Cancel/Escape protects dirty source. The remaining tools
cover block conversion/reordering, folding, zen writing, inline commands/keys/
spoilers, smart typography, Markdown, accessibility checks, link checks,
automatic anchors, drafts, mentions and wiki-page autocomplete.

Public **Previous / Next** cards follow visible sidebar order below reactions.
Drafts and redirect pages are excluded. A missing neighbor keeps its slot;
long titles truncate on narrow screens.

## Decisions and compatibility

- The user approved the semantic HTML extension and authorized all remaining
  phases without further approval gates. Existing HTML and legacy codec inputs
  remain supported; no automatic database rewrite is performed.
- Private notes stay in stored author content. Unauthorized authors cannot add
  them; existing notes are preserved during their edits. Public APIs, Preview
  without authorized note mode, search, metadata and Markdown export remove
  them server-side before responding. Drafts and source preferences are local,
  scoped to account/space/page/language as appropriate; drafts clear on logout.
- Preview uses shared public CSS inside Shadow DOM to isolate editor controls.
  It is a preview of content styling rather than a second full website shell.
- Activity diagrams use flowcharts in Mermaid. Use-case diagrams require the
  optional owner-hosted PlantUML service. There is no automatic external service.
- Attachments accept PDF signatures or valid UTF-8 TXT/MD/CSV/JSON, up to 5 MB.
  Active HTML/SVG uploads are refused. Downloads force attachment disposition.
- Local HTML drafts are untrusted on restore. Their contents must still pass
  the same save/Preview/server policy. Other authorized page editors share the
  existing page-edit permission model; this update does not introduce private
  per-user server drafts or space-level ACLs.
- Ordinary Markdown maps to standard Markdown. Complex blocks fall back to
  sanitized semantic HTML with export warnings. Internal notes never export.

## Adding a block

Add a module in `public/wiki-editor/plugins/`, register its command using the
shared `common` helper and include its name in `wiki-editor-config.js`. Reuse
native TinyMCE dialogs, `replace()` for a single undo transaction, and escaped
text for settings. Container bodies remain rich HTML. Add every persisted
attribute to the strict shared schema, update the server policy, then add public
rendering/CSS and Markdown fallback as needed. Include nested serialization,
malicious-input, keyboard, dark/light and narrow-screen tests. Rebuild assets
so the shipped plugin bundle includes the module.

## Migration

Use a JSON array of exported pages, each with a `content` language map:

```sh
npm run editor:migrate -- pages.json
npm run editor:migrate -- pages.json --write --output migrated-pages.json
```

The first command reports a dry run. The second writes a **new** file and refuses
to overwrite the source or an existing output. It validates/sanitizes HTML,
preserves marked author notes, and leaves legacy BBCode entries unchanged for
the runtime codec. Review the output and keep the original backup before any
owner-controlled import. It neither connects to nor rewrites a production DB.

## Validation and CI

```sh
npm run build:assets
npm test
npm run test:editor -- --workers=2
npm run test:all -- --workers=2
```

`test:all` builds local assets, runs all unit tests and then the entire browser
suite. `test:functional`, `test:security`, `test:a11y` and `test:visual` select
groups. Each security family has a script, for example
`npm run test:security:xss -- --project=chromium`. The other suffixes are authz,
internal-notes, csp, iframe, ssrf, importers, uploads and storage. Browser role
states and payloads are in `tests/fixtures/`. Actual controller authorization,
CSRF and database privacy checks also run against SQLite in Node tests.

CI uses the pinned Playwright container. Both browser workflows build assets;
the WebKit split includes the new editor and security suites. Baselines use
project names rather than OS names. Font rasterization still varies by platform:
review Linux screenshot differences before approving any baseline changes.

See [the security audit](../SECURITY_AUDIT.md) for observed results, scope and
remaining environment checks. A passing automated suite is not a production
penetration test or a guarantee that no vulnerability exists.

## Licenses

TinyMCE Community 8.11.0 uses GPL-2.0-or-later; there are no premium plugins.
CodeMirror, Prettier, Mermaid and KaTeX use MIT licenses. DOMPurify is dual
Apache-2.0/MPL-2.0; the Apache option is distributed with its notices. YAML uses
ISC. The browser build copies transitive dependency notices and writes
`public/vendor/wiki/dependencies.json`. ELK is not redistributed. The existing
MIT project notice does not remove third-party GPL obligations; distributors
must assess the combined distribution and provide corresponding source where
required. No commercial TinyMCE license is supplied by this project.
