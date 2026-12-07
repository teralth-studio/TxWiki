# Default public template

The public wiki, public user profiles, personal settings and authentication pages live here.

- `css/`: browser stylesheets, grouped by page or shared component.
- `js/`: browser scripts and generated bundles. `js/src/` contains the editable React sources.
- `public/`: HTML pages, error pages, fonts and locally hosted third-party resources.
- `settings.json`: template identity and editable settings.

Run `npm run build:assets` from the project root after changing source files. The build also refreshes the internal fallback and the downloadable `custom/templates/templates_default.zip` template.

The application serves explicitly registered assets. Source files, credentials and arbitrary uploaded JavaScript are not public asset routes. External themes are installed alongside `default`, never over it. User images belong in `uploads/` and are excluded from release packages.
