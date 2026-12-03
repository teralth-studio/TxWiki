# UPDATE 17 validation

Validation was performed locally on Windows on December 2, 2026. These results do not certify a remote GitHub Actions run or a production deployment.

## Installation, assets and unit tests

A clean source checkout was installed with Node.js 24.23.0 and npm 11.21.3, matching the workflow's Node.js major version. `npm ci`, dependency-tree validation, asset construction and all 278 unit tests passed. The ordinary working checkout also passed all 278 unit tests. The default theme reference ZIP was rebuilt through the asset build.

Coverage includes new-table creation, updater migrations, package contents, public-profile privacy, biography sanitation, image validation, follow and feed authorization, account deletion, and atomic enforcement of the 30-day username-change limit. The 2FA unit test uses a fixed test clock so the exact cookie-lifetime assertion is deterministic; lifetime and replay checks remain enabled.

## Browser coverage

The complete suite passed 881 tests across Chromium, Firefox, WebKit, mobile Chromium and mobile WebKit with four workers. The final focused public-profile suite passed 15 tests across the three desktop engines, including mobile-width layouts, both themes, accessibility, privacy, feed moderation, banner upload, author links and username changes. Existing visual baselines were retained.

The workflow and Playwright's CI default now use four workers instead of ten. High-concurrency reruns exposed timeouts across unrelated tests on the shared local host. This changes concurrency only: the projects, test selection, assertions, snapshots and CI retry policy are unchanged. Passkey fixtures also wait for the login form to finish initializing before injecting a session, avoiding a race with the initial authentication request.

The clean source checkout was given a Git repository boundary before its final asset build so Tailwind honors the same ignored paths as a normal checkout. Builds made without that boundary were discarded from final validation.

The final clean Node.js 24 matrix completed successfully with the exact per-project workflow commands and CI settings:

| Project | Tests completed | Cases requiring CI retries |
| --- | ---: | ---: |
| Chromium | 293 | 0 |
| Firefox | 293 | 5 |
| WebKit | 293 | 2 |
| Mobile Chromium | 1 | 0 |
| Mobile WebKit | 1 | 0 |
| Total | 881 | 7 |

All seven cases passed their CI retries. Additional isolated reruns covered their variants twice with retries explicitly disabled: Firefox passed 32 checks and WebKit passed 12 checks. Initial failures included local browser initialization timeouts and a native Firefox process failure; these were not silently omitted. The final unit rerun passed 278/278 tests, with no skipped or cancelled tests. The workflow configuration unit guard now checks the four-worker setting in both files.

A SHA-256 comparison verified that all 751 tested source/runtime files match the working checkout, including generated CSS and the default theme reference ZIP. Documentation and ignored task/memory files are outside that comparison.

Local evidence is retained in ignored `.agents/update17-node24-workflow-verified.log`, `.agents/update17-node24-rechecks.log`, `.agents/update17-node24-webkit-rechecks.log`, `.agents/update17-node24-unit-final.log` and `.agents/update17-source-verification.json`. The rechecks log includes the earlier unit configuration-guard failure; the separate final unit log records the successful rerun after correcting that expectation.

## Security gates

- `npm audit --audit-level=low`: no known dependency advisories reported at validation time.
- Gitleaks 8.30.1: no leaks reported across 198 Git commits or the clean source snapshot.
- Zizmor 1.33.1, auditor persona, medium threshold and strict collection: no findings reported, including after the workflow concurrency change. Local execution used offline audits; GitHub-token-dependent online audits remain specific to the GitHub environment.
- CodeQL 2.27.6, JavaScript/TypeScript `security-extended`: 105 queries completed. The exact workflow SARIF gate passed. Fourteen existing findings matched previously reviewed source annotations; no new suppressions were added and no unreviewed findings remained.
- The tracked environment template policy passed; no real `.env` or private signing key was added to the change.

Scanners report their observed results and do not prove that all vulnerabilities are absent. Linux-specific runner behavior, physical authenticators, live production MySQL and external providers were not certified by this local run.

## Release-only steps

Release tag/branch validation, private signing, signed ZIP generation and GitHub publication are conditional release operations. They were not triggered for this implementation. The trusted updater public key was unchanged, and no release, commit, push or deployment was performed.
