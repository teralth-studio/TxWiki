# Security policy

## Reporting

Do not put secrets, private page content, credentials or a working exploit
against a public installation in a public issue. Use the repository's GitHub
**Security → Report a vulnerability** private reporting feature when enabled.
If it is unavailable, ask a maintainer for a private reporting channel without
publishing the exploit. Include the version, affected route, required role,
reproduction steps and expected impact using synthetic data.

## Supported versions

Security fixes target the current stable code line. Older installations should
upgrade using verified signed packages. This policy does not promise ongoing
backports to old releases. Experimental builds require separate validation.

## Relevant settings

- Keep the trusted updater key unchanged unless following an approved key
  rotation plan. Do not commit signing keys, `.env` or backups.
- Serve through HTTPS and configure trusted proxies correctly so secure cookies
  and request origins work. Do not disable CSRF, authentication or server
  permission checks to solve a deployment problem.
- `public/wiki-editor-settings.js` defines source/note roles and iframe hosts.
  Default source and internal notes are administrator-only. Prefer iframe
  allowlists; `any` broadens the CSP to HTTPS frames and warrants review.
- `scripts/editor-content.js` and `scripts/page-html-policy.js` are authoritative
  on the server. Editor-side validation is supplementary. Preserve server-side
  note filtering when adding public APIs, caches, search or exporters.
- Keep PlantUML disabled unless using an owner-controlled server. Remote
  includes are unsupported. Do not bypass SSRF checks for the link checker.
- Uploaded attachments are downloads. PDF signatures are type checks, not
  malware scanning; treat downloaded documents as untrusted.
- Browser drafts may contain private content on the user's device. Logout
  clears the wiki's drafts, but shared-device/browser access remains a risk.
- CSP is generated in `server.js` from the iframe configuration. Scripts have
  no `unsafe-eval` or inline handlers. Inline styles remain needed for editor
  layout and rendered content. Maintain the policy when changing integrations.

Run `npm test`, `npm run test:security`, `npm run test:a11y` and `npm audit` before
release. See [SECURITY_AUDIT.md](SECURITY_AUDIT.md) for test boundaries and
unverified deployment conditions.

Passkey authentication requires server-verified WebAuthn signatures and user verification. It bypasses only the additional TOTP challenge for that authentication, never the account's 2FA setting. Registration requires a verified account, a completed password rotation and the current password. Challenges are short-lived, session-bound and atomically consumed; registration is bound to the account's current credentials. Password and OAuth authentication retain their existing 2FA checks. See [docs/passkeys.md](docs/passkeys.md) for deployment requirements and automated test boundaries.
