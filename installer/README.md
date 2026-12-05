# Installer

The installer is available at `/installer` until the application is configured.
Numbered steps use `/installer/1` through `/installer/7`. Installed sites show
`already_installed.html` instead of enabling setup again.

- `steps/`: one React component directory per step.
- `scripts/src/`: state, validation, translations, routing and browser API integration.
- `scripts/data-importer.js`: server-only MySQL/MariaDB importer; never served to browsers.
- `scripts/build-frontend.js`: generates production HTML, JavaScript, CSS and local fonts.
- `css/source.css`: installer design tokens and source styles.

Build from the project root with `npm run build:assets`. Only the language is
stored in browser storage. Setup keys, passwords and import tokens stay in
memory. Setup requests require the local setup key and a matching request origin.

Import reads supported TxWiki tables in a read-only transaction and keeps a
bounded snapshot in server memory for 30 minutes. Final installation writes it
to an empty destination inside a transaction. It preserves drafts, translations,
revisions, roles and recent history; it does not copy accounts, passwords,
sessions or service credentials. Source image files are not transferred by a
database import.

The destination supports MySQL/MariaDB and SQLite. SQLite is not an import source.
SMTP testing sends a real message when enabled. The initial administrator uses
the same password rules as public registration and is not forced to change the
password on first sign-in.
