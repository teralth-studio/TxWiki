# Passkeys

Users can add and remove passkeys in **My account → Security**. Adding or removing a key requires the current password. Up to ten keys can be registered per account. A compatible authenticator must support discoverable credentials and user verification through a PIN or biometrics.

**Sign in with a passkey** verifies a signed WebAuthn response and does not ask for a separate TOTP code. It does not disable two-factor authentication: password and OAuth sign-ins continue to require 2FA when it is enabled. Existing password changes, email verification, CAPTCHA, rate limits and session protections still apply.

Configure `BASE_URL` with the site's canonical HTTPS address, including its hostname. WebAuthn keys are tied to this hostname; changing domains does not transfer existing keys. Local development can use `http://localhost:PORT`. IP addresses are not valid relying-party identifiers. TLS termination at a reverse proxy is supported when the public HTTPS address is configured in `BASE_URL`.

The server stores public credential material, counters and names, never the authenticator's private key or biometric data. Challenges expire after five minutes, are bound to the session and ceremony, and are consumed atomically before verification. Registration is also bound to the account's current password and 2FA configuration. Authenticated sessions are regenerated and bound to the current credentials; a deleted passkey cannot authenticate again. Removing a key invalidates other account sessions.

`user_passkeys` and `passkey_challenges` are created by both installation schemas and the startup schema repair, with separate single-statement updater migrations. Back up the database before updating, as usual. No existing 2FA secrets are removed or rewritten.

The implementation uses the locally installed SimpleWebAuthn server verifier. Reference: [SimpleWebAuthn passkeys guidance](https://simplewebauthn.dev/docs/advanced/passkeys/).

Automated coverage includes enrollment with a Chromium virtual authenticator, valid and tampered signatures, ownership, expired and replayed challenges, required user verification, CSRF, password/OAuth 2FA, deletion, themes, mobile layout and unsupported-browser behavior. Playwright's WebKit build may not expose the credentials API; those cases verify the disabled controls and rejection paths. Testing a physical authenticator on deployed HTTPS infrastructure remains a deployment check.

Validation on 2026-12-02: all 274 unit tests passed; the final focused profile/passkey browser run passed 27/27 and the support-card rerun passed 12/12. The earlier broader run passed 226/245: 18 cases used a selector that assumed Security contained only one section, which was updated to test both separate blocks; one unrelated support-card timing failure passed its rerun. No assertions were disabled or snapshots accepted. Asset build, syntax checks and diff checks passed; dependency audit reported no known advisories after updating Terser. These are local results, not a report of a completed GitHub Actions workflow or a live MySQL/physical-authenticator deployment test.
