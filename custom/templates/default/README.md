# TxWiki public template

React, TanStack Router and Tailwind CSS. Vite compiles the approved design into same-origin assets for Express. All routes use the existing TxWiki API.

From the repository root:

- `npm run dev:wiki` serves the frontend on port 8080 and forwards API requests to a TxWiki server on port 3000.
- `npm run build:assets` builds the public assets, administration assets, installer, internal fallback and editable theme archive.
- `npm run test:wiki` runs the template tests.
- `npm run typecheck:wiki` checks the TypeScript sources.
