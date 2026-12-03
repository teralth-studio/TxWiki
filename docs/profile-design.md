# User profile design

The visual refinement applies only to public author profiles (`/user/:id/*`) and personal account pages (`/profile/*`). Administration and documentation retain their existing design. Existing interface copy, translations, account permissions and authentication flows are preserved.

## Design

The public author cover, overlapping avatar, identity and section navigation form one surface. A neutral circular cover motif appears only when no banner has been uploaded. Personal details sit beside the biography on larger screens and above it on phones. Biography content keeps a readable measure; feed posts and replies retain their own hierarchy.

Personal account pages retain separate task blocks. Their headings, field sizes, action spacing and navigation now share a consistent rhythm. Full name and preferred language share a row on larger screens and stack on phones. Labels and controls have consistent heights across browser engines. Summary information uses one divided strip, and privacy switches remain aligned ahead of their labels. Public-profile settings now render the current sidebar avatar through the same identity renderer as the other account pages.

Colors follow the existing semantic light/dark tokens and local typography. No remote font, new dependency or decorative animation was introduced. Keyboard focus remains visible. Decorative cover geometry is excluded from the accessibility tree.

## Review and verification

Before/after screenshots were inspected at desktop and phone widths for the public profile, summary, settings, security and public-profile settings. The public-profile and passkey suites passed 24 browser tests. An additional three-engine form check passed at 320, 768 and 1440 pixels in both themes, including horizontal-overflow checks, desktop field alignment and axe accessibility checks. Initial contrast and WebKit native-control alignment failures were corrected rather than ignored.

Local screenshot evidence is under `.agents/profile-design/`; targeted test logs are `.agents/profile-design-tests-final.log` and `.agents/account-design-tests-aligned.log`. These are local fixture accounts, not production user data. No release or deployment is produced by this design change.

The clean Node.js 24 workflow-equivalent validation rebuilt the assets and theme reference ZIP, passed all 278 unit tests, and completed all five Playwright projects:

| Project | Completed tests | CI result |
| --- | ---: | --- |
| Chromium | 294 | Passed without retries |
| Firefox | 294 | Passed; one existing toast assertion needed retries |
| WebKit | 294 | Passed without retries |
| Mobile Chromium | 1 | Passed without retries |
| Mobile WebKit | 1 | Passed without retries |
| Total | 884 | No outstanding failures |

The toast test was attempting to inspect an entry-animation class after other assertions, by which time the short animation could have ended. Its synchronization now observes actual class mutations from before the notification appears. Checks for notification text, translated dismissal control, position, success styling and automatic dismissal remain enabled; runtime notification behavior was unchanged. The corrected test passed twice per desktop engine with retries disabled (6/6). The full WebKit run also exercised the corrected test. Existing visual baselines and test coverage were retained.

Evidence: `.agents/profile-design-workflow.log`, `.agents/profile-design-toast-rechecks.log` and `.agents/profile-design-source-verification.json`. Results are local Windows runs with Node.js 24, not an observed remote GitHub Actions execution.
