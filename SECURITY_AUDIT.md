# UPDATE 10 editor security review

## Administration-only editor follow-up

The user's subsequent clarification supersedes the earlier public-tab layout.
Authoring tabs and TinyMCE now exist only in the admin page routes. Public pages
remain read-only UI even for administrators, and obsolete public edit queries
do not initialize editor capabilities or runtime requests. Existing server
authentication, permission, CSRF and public-note filtering remain in force.

The save response includes the confirmed numeric page ID so newly created pages
can retain a stable protected admin URL without an extra production read. Page
opening still fetches fresh protected detail. Native menu source/media entries
respect capabilities; permitted font sizes and line heights are strictly bounded
in both editor and server policies. Help keyboard references remain self-hosted.

UI regression coverage includes public/admin separation, native menus, overflow,
mobile button spacing, dirty cancellation, save/reload IDs, source review and
security payloads. Local draft keys follow the admin page path. These checks
do not expand the previous production-environment certification claims.

Follow-up validation: **259 unit tests passed**. The complete editor/security
matrix passed **174/174** in Chromium, Firefox and WebKit, including visual
comparisons without ignoring or updating snapshots. The earlier intentional
baseline refresh passed 24/24; desktop/mobile screenshots were inspected.
The historical import/admin checks passed 12/12 and 22/23 respectively; the one
tooltip interception was corrected with non-interactive tooltip CSS and its
focused regression passed. No tests were skipped in these final runs.

Review date: 2026-11-29. Scope: the TinyMCE integration, its new blocks, public
renderer, supporting APIs and their interaction with existing page saves,
revisions, permissions, backups and asset delivery. This is a source review and
automated regression exercise on the local checkout, not certification of a
live installation or a claim that the whole application is vulnerability-free.

## Attack surface

| Inputs | Trust boundary and outputs |
| --- | --- |
| TinyMCE typing, paste, native/custom dialogs, source HTML, restored drafts | `editor-content.js` plus `page-html-policy.js` on saves, Preview and publication; stored author HTML, public page HTML and JSON. |
| Markdown file/text, OpenAPI JSON/YAML | Bounded parsers, no reference fetching, shared sanitation; editor insertion, Markdown export and API blocks. |
| Images and attachments | Existing image conversion path; signature/UTF-8 checks and bounded attachment controller; media/download responses, DB snapshots. |
| Iframe URLs/pasted markup | Exact host policy, HTTPS, server reconstruction, mandatory sandbox; public and Preview frames under generated CSP. |
| Link-check URLs and redirect/DNS responses | Public-address validation and pinned lookup on each hop; status-only result, no remote response body. |
| Mermaid/KaTeX/optional PlantUML source and SVG | Limited source, strict browser renderers, prohibited directives, SVG allowlist/DOMPurify; local rendered SVG/math and downloads. |
| Page IDs, slugs, language, mentions, embeds | Authentication, fresh role/permission checks, active-space queries, published-only embed selection; minimal JSON without account email/authentication fields. |
| Variables, synced tabs, task state, toolbar/source preferences | Validated storage and text-only DOM updates; reader UI, clipboard and local persistence. |
| Internal notes and revision content | Role-sensitive server filtering and preservation; public APIs, search, metadata, exports and embed responses never use raw note HTML. |
| HTML/config/dependency files | Local revisioned assets, CSP, pinned added dependencies, notices and build inventory; browser bundles and editable theme reference ZIP. |

Sitemap generation selects public route metadata rather than article HTML.
There is no RSS endpoint in this checkout. Browser tests do not simulate an
actual CDN: sensitive editor, embed, export and attachment responses use
`private, no-store`. A reverse proxy must honor these headers.

## Findings addressed

These are issues or unsafe boundary conditions identified while implementing
the new integration. They are not asserted to have been exploitable in every
previous production release.

| Severity | Reproduction / affected area | Fix | Regression coverage |
| --- | --- | --- | --- |
| High | Marked notes inside unknown wrappers, table cells, frames or nested blocks could survive tag normalization or be flattened into public text. | Remove marked subtrees before transforms; preserve canonical markers only in authorized author views. Apply the same public filter to page JSON, Preview, search text, descriptions, exports and embeds. | `editor-content.test.js`, `editor-routes.test.js`, `tinymce-security.test.js`, `security/internal-notes.spec.ts`. |
| High | An unauthorized author could submit a forged private note or overwrite a page whose hidden notes they cannot see. | Reject newly supplied note markers without capability; preserve existing notes with stable parent/sibling placement during ordinary edits and revision restore. Evaluate current role per request. | `editor-content.test.js`, `editor-routes.test.js`. |
| High | Direct source/iframe requests or a modified browser capability object could bypass hidden editor controls. | Authorize source requests and iframe changes on the server, compare saved frames, require page permissions, and preserve production CSRF origin/token checks. | `editor-routes.test.js`, `page-publication.test.js`, `security/authz.spec.ts`, `security/iframe.spec.ts`. |
| High | A broken-link checker could request loopback, metadata addresses, private IPv6/mapped IPs, encoded IPv4 or a public URL redirecting internally. | Validate all DNS answers, pin the actual connection's DNS result, repeat checks after redirects, refuse credentials/nonstandard ports/protocols; HEAD only and return status. | `editor-link-checker.test.js`, `security/ssrf.spec.ts`. |
| High | Raw iframe HTML, host suffix confusion, `srcdoc`, event handlers or attacker sandbox settings could add active content or top navigation. | Rebuild frames from strict validated attributes; exact HTTPS hosts, fixed sandbox and referrer policy, bounded dimensions; derive `frame-src` from configuration. | `editor-content.test.js`, `tinymce-security.test.js`, `security/iframe.spec.ts`, `security/csp.spec.ts`. |
| High | Imported or pasted mXSS, SVG/MathML payloads, unsafe CSS, clobbering IDs and malformed `data-*` could reach rendering. | Parsed whitelist sanitation, validated metadata and prefixed IDs, unsafe-style/protocol rejection, stripped editor artifacts; source review reports removals before applying. | `editor-content.test.js`, `wiki-blocks.test.js`, `security/xss.spec.ts`, `security/importers.spec.ts`, `security/tinymce-phase2.spec.ts`. |
| High | A live page embed or direct attachment URL could disclose draft/WIP/private content or another space's page. | Scope embeds to active-space published content; exclude WIP body and spoiler excerpt/image. Public attachment access requires a reference in published, non-WIP, publicly filtered content in the stored space. | Actual SQLite/controller cases in `editor-routes.test.js`, attachment unit tests and editor security/browser tests. |
| Medium | Concurrent or repeated conversion/network work could exhaust server resources. | Per-route limits, 2 MB HTML, 50-level/50,000-node bounds, block-count/source-size bounds, 5 MB attachments, bounded URL batches/redirects/DNS/network timeouts, eight simultaneous link checks and two per starting host. Busy checks return unchecked. | `editor-content.test.js`, `editor-link-checker.test.js`, `editor-attachments.test.js`, importer and navigation/performance tests. |
| Medium | PlantUML could fetch remote includes or return executable SVG; formulas could request external assets or expand without bounds. | Owner-only configured service, public DNS pinning, reject includes/preprocessor/URLs, bounded sanitized SVG; KaTeX trust false, prohibited commands, maxExpand/maxSize. Strict Mermaid with callbacks rejected. | `editor-diagrams.test.js`, `security/csp.spec.ts`, additions/importer cases. Live PlantUML networking is not certified. |
| Medium | Spoofed file types or user-selected filenames could create executable uploads or path traversal; byte buffers would not survive JSON backup restoration reliably. | PDF signature/UTF-8 checks, reject HTML/SVG, random IDs, cleaned names, base64 in the attachment DB table, forced download/nosniff/sandbox and no-store. Include table in encrypted backup snapshots and automatic schema repair. | `editor-attachments.test.js`, actual SQLite/API cases and `security/uploads.spec.ts`; existing backup/updater tests. |
| Medium | Saved variable values or storage tampering could become markup, and draft recovery could cross languages/accounts or remain after logout. | Text nodes/textContent for values, validated stored shapes and limits, account/space/page/language-scoped draft keys, input-time content/key capture, disposal guards and logout draft removal. | `security/storage.spec.ts`, additions variable-copy case, `e2e/editor-recovery.spec.ts`. |
| Low | Hiding the editing toolbar for Page settings hid TinyMCE's dialog sink, leaving the recovery prompt inaccessible. A settings click during editor mounting could also be overwritten by the pending initial tab selection. | Keep the dialog sink visible while hiding only toolbar controls; disable page tabs and fields during mounting. | `e2e/editor-recovery.spec.ts`, historical administration navigation cases. |
| Low | Re-editing a file tree or moving collection entries could lose source indentation or stable IDs. | Store bounded source and retain IDs/aliases on replacements, preserve nested bodies and clean temporary UI from serialization. | `e2e/editor-recovery.spec.ts`, `tinymce-additions.spec.ts`, block/schema unit tests. |

## Checks performed

- Built all locally hosted editor/renderer assets and the editable Default theme
  reference ZIP using the project build. No production release was generated.
- Node unit/controller tests cover actual SQLite tables, parameterized queries,
  production CSRF middleware, role revocation, unauthorized access, cross-space
  identifiers, public-note filtering and attachment download boundaries.
- Playwright uses deterministic local fixtures and production asset delivery.
  Synthetic role `storageState` fixtures cover UI behavior; they do not replace
  the real controller tests. Payload tests monitor script dialogs, injected
  state and executable output. Native dialogs, dirty cancellation, nested blocks,
  saving, locale switching, navigation and 12,000-line source virtualization
  have browser coverage.
- Focused axe scans cover the editor and representative public-style blocks in
  light/dark themes. Visual baselines cover mobile/desktop and all three engines.
  These are scoped checks, not an accessibility certification of every admin UI.
- `npm audit --json` returned **0 reported vulnerabilities** during this review
  (471 dependency entries in its report). This is an advisory database result,
  not evidence of the absence of unknown vulnerabilities.
- New dependency versions are pinned and the lockfile is retained. Browser
  dependency inventory and license notices are generated from build inputs.
  Optional ELK is excluded from the Mermaid browser bundle. TinyMCE's GPL terms
  remain applicable; no premium plugin or CDN editor dependency is used.

### Observed regression results

| Command / scope | Actual result |
| --- | --- |
| `npm run build:assets` | Passed; local bundles and `themes/default.zip` rebuilt. |
| Final `npm test` | **257 passed, 0 failed, 0 skipped.** |
| First complete browser matrix, before the last fixes | 690/693 passed; Firefox exposed a spoiler-control collision, an editor-readiness wait and one context teardown timeout. |
| Subsequent full Firefox matrix | 234/235 passed; identified the debounce/Enter search race. The remaining case was corrected and passed on the controlled search rerun below. |
| Chromium/WebKit affected suites | 278/280 passed; the same search race and one intentional stale visual baseline were subsequently resolved. |
| Final search/empty-search/controlled-delay regression across all engines | **9/9 passed.** |
| Mermaid labels and supported template families across all engines | **6/6 passed.** |
| Maintenance-editor locale/readiness regression across all engines | **3/3 passed.** |
| Firefox mobile spoiler and table geometry follow-up | Table cases passed; the spoiler passed after reserving space for both copy controls. |
| Final `npm run test:visual -- --workers=2` without baseline updates | **24/24 passed**, including full-height block references. |
| Final `npm run test:a11y -- --workers=2` | **6/6 passed**, light/dark in Chromium, Firefox and WebKit. |
| Current Playwright discovery | **708 cases in 28 files** (236 per engine), including the new search and complete-gallery cases. |
| `git diff --check` and application/server/runner syntax checks | Passed. |

The 708-case inventory was covered through the complete run and subsequent
focused reruns/additions. There was **not** a single final 708-case clean run;
the table preserves the intermediate failures rather than presenting them as
passing runs. All identified failing cases have a successful corrected rerun.
Screenshots were inspected before accepting intentional baseline changes.

## Limits and remaining operational risks

- No live MySQL/MariaDB server, deployed reverse proxy/CDN, real OAuth/captcha
  service or owner-hosted PlantUML server was available for end-to-end testing.
  SQLite integration and both schema definitions/migrations were reviewed;
  release operators must still test a backed-up MySQL upgrade in staging.
- CodeQL and Semgrep were not installed locally and were not claimed as run.
  Repository CI security gates must execute before publication. This review
  did not scan every historical commit for secrets or exercise every legacy
  subsystem as an adversarial penetration test.
- CSP disallows inline scripts/handlers and unsafe-eval. `style-src
  'unsafe-inline'` remains for TinyMCE, CodeMirror, KaTeX and existing rich
  content/layout styles. Trusted Types enforcement is not enabled because the
  current renderer/editor stack has not been validated under it.
- Broad `pages.create_edit` permission intentionally allows editing shared
  pages and drafts in the existing application model. Do not assume newly
  introduced per-user or per-space ACL isolation. Local draft storage remains
  readable by anyone with access to that browser profile.
- Attachments have per-file limits but no new per-account storage quota or
  antivirus service. PDF magic bytes do not prove a document is safe. The
  existing overall encrypted DB backup size limit still applies; monitor
  attachment growth and backup capacity before enabling high-volume uploads.
- Link-check concurrency also applies to redirect destinations. Egress firewall
  rules remain useful defense in depth.
- Public embeds may still be blocked by the remote provider's own framing
  headers. A fallback link remains available; do not relax sandbox/CSP to
  bypass a provider restriction. Iframe `any` mode requires owner review.
- Screenshot rasterization varies across Windows and Linux. Review CI visual
  differences with the same local fonts; do not blindly overwrite baselines.
- Not every block combination, Unicode input, screen reader, real mobile
  device or network timing has been exhaustively tested. New blocks must add
  regression cases at every server/public boundary.

See [SECURITY.md](SECURITY.md) for reporting and configuration and
[the editor guide](docs/editor-update10.md) for reproducible commands.
