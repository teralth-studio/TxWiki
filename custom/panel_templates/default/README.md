# Default administration template

- `css/`: administration stylesheets.
- `js/`: the administration shell, page editor and their browser scripts.
- `public/admin.html`: the administration HTML entry point.
- `settings.json`: template identity and settings.

Shared fonts and third-party browser libraries are registered centrally and served from the default public template. The server, permissions, validation and database operations stay in the backend. Run `npm run build:assets` from the project root to rebuild browser resources and the internal fallback.
