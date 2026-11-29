# TinyMCE documentation blocks — phase 2

Historical phase-2 checkpoint. The remaining phases are now implemented; see
[the current integration guide](editor-update10.md) and [security audit](../SECURITY_AUDIT.md).

## Modules and integration

| Module | Responsibility |
| --- | --- |
| `public/wiki-editor/plugins/common.js` | Native TinyMCE dialogs, atomic edits and insert-command registry. |
| `callout.js` | Four fixed types, custom title/color/searchable icon, collapsible/default-open settings, contextual editing; body remains rich, nested, editable HTML. |
| `spoiler.js` | Semantic nested details/summary and editable body, title/default-open settings and contextual editing. |
| `linkcard.js` | Whole-card links, separate internal/external behavior, read-only editor unit, double-click/context editing. |
| `card-grid.js` | Editable card containers with 2/3/4 columns and a single mobile column. |
| `code-tabs.js` | Code-file dialogs, add/remove files, per-file language/name/highlights/numbers/collapse/wrap options. Uses the Community codesample/Prism stack, with the shared public Prism renderer. |
| `api-endpoint.js` | Semantic collapsible endpoints, method/path/base URL/title, optional editable sections, response status badges and nested code containers. |
| `openapi.js` | Local JSON/YAML file or text parsing, endpoint selection grouped by tag; no reference fetching. |
| `preview-tabs.js` | Distinct Editor/Preview tabs; keeps the TinyMCE instance, selection and history, restores scroll, follows live theme and cleans up renderers. |
| `slash-commands.js` | Native Autocompleter API; insertion commands filtered by text and usable with the keyboard. |
| `public/wiki-block-schema.js` | Shared attribute validators, URL checks, heading identifiers and code-copy/download helpers; usable in Node and the browser. |
| `public/wiki-blocks.js` | Public/preview behavior: code tabs, copy/download/collapse/wrap, API URL copy, contrast variants, heading links and nested anchor reveal. |
| `public/wiki-blocks.css` | Shared light/dark block presentation, editorial blockquotes and responsive layouts. |
| `scripts/page-html-policy.js` | The production HTML sanitizer policy used by save/read/preview; authoritative attribute validation and a depth limit of 50. |

Paths in the table that omit their directory are under
`public/wiki-editor/plugins/`. The existing application still owns the right
Sections panel and scroll-spy. Its heading IDs now come from the shared schema.
Old `#section-N` reader bookmarks are resolved to their original heading index.

The initial compatibility controls have been replaced. Existing document HTML
and legacy encoded content remain readable; there is no database rewrite.
Advanced new blocks retain semantic HTML and validated `data-*` configuration.
Rendering-only controls and TinyMCE attributes are excluded from saved HTML.
Merged table cells and the original editor/public integrations remain supported.

## Configuration

`public/wiki-editor-config.js` lists plugins, toolbar groups, valid elements,
style policy and the public `codeBlock` defaults:

```js
codeBlock: {
  collapseByDefault: true,
  collapseThreshold: 25,
  wrapByDefault: false,
}
```

Code settings use `true`, `false` or `auto` per file. Short files do not show a
collapse control. Copy/download operate on complete original code, exclude line
numbers and strip diff markers. Download names are reduced to a safe basename.
Editors show the full code; collapse is a reading/preview behavior. All code
language choices have local Prism grammars, including Kotlin, Swift and diff.

Headings receive `wiki-h-` IDs derived from Unicode text, with accents normalized
and duplicate suffixes. Unchanged headings keep their identifiers across reloads
and repeated editing. IDs on inactive page panels are temporarily suspended to
avoid duplicate IDs between the view and edit panels.

## Preview decision

Preview uses an open Shadow DOM region with the same public stylesheets and
theme context. This avoids WebKit's refusal to run parent-installed interactive
handlers inside a script-disabled iframe. It does **not** enable iframe scripts
or loosen the site's CSP. HTML passes through the authenticated server preview
sanitizer before insertion. Public block controls are created by trusted
application code; uploaded HTML never supplies scripts or handlers. Source code,
event handlers, SVG and prohibited embeds remain filtered. Theme styles remain
isolated from the surrounding editing UI.

The internal-notes switch is present and off initially. Internal-note authoring
and authorized note-preserving preview are part of phase 3. At this checkpoint
the server always removes marked notes, regardless of the switch, so existing
private marks cannot leak through preview.

## OpenAPI safety and limits

The pinned `yaml` 2.9.1 parser is bundled locally and loaded only when importing.
Its ISC license ships alongside the vendor bundle. TinyMCE remains Community
GPL-2.0-or-later; no premium or remote service is introduced.

Input is limited to 1 MiB, 200 endpoints, 50 object levels and 50,000 visited
values. YAML aliases, duplicate keys, prototype-related keys and remote `$ref`
values are rejected. Local references are not resolved or fetched. Descriptions
are inserted as escaped text; imported endpoints become independent editable
blocks, with no live connection to the source. Code dialogs allow at most 30
files and 1 MiB of code, with a per-file line limit. Highlighting is skipped for
oversized individual snippets while full copy/download remain available.

## Extending a block

1. Add a module registering `window.TxWikiEditorPlugins[name]`. Use the common
   dialog/replace helpers, escape text and preserve container HTML on edits.
2. Add its name to `customPlugins` and append new controls to the final toolbar
   group. Existing ordering stays intact. The asset registry discovers local
   plugin scripts and includes them in the content revision.
3. Define any new saved attributes in `wiki-block-schema.js`; keep the whitelist
   restrictive. Update the production sanitizer for any new semantic element.
4. Add scoped public/preview CSS and the smallest necessary public enhancement.
   Do not insert user-controlled values with `innerHTML`, execute expressions or
   fetch remote resources implicitly. Disconnect observers/listeners on cleanup.
5. Add browser round-trip, nesting, keyboard and security regression checks.

## Validation commands and limits of this checkpoint

```text
node --test tests/unit/*.test.js
npx playwright test tests/e2e/tinymce-base.spec.ts tests/e2e/tinymce-blocks.spec.ts tests/security/tinymce-phase2.spec.ts
npm audit
npm run build:assets
```

The browser fixtures exercise actual compiled assets and the production
sanitizer policy, with restricted script CSP. They are not a replacement for
live-database end-to-end authorization/CSRF/IDOR tests. The complete security
matrix, accessibility audit, remaining block families, CodeMirror source editor,
Markdown extensions, migration utility and full historical toolbar-test migration
remain in the later approved phases. No deployment or release has been made.
