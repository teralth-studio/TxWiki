# Theme templates and installed themes

Public templates live in `templates/`; administration templates live in
`panel_templates/`. The managed `default/` directories contain the production
HTML, CSS and JavaScript. The application also carries a verified internal
fallback under `scripts/default-theme/`, so removing the template directories
does not remove the built-in interface.

`templates/templates_default.zip` is the editable, installable starter template. It contains
`settings.json` and `theme.css` at the ZIP root, plus the public HTML and CSS
reference files in `source/public/`. Edit the theme settings and stylesheet,
give the theme a name other than `Default`, then upload the ZIP in the
administrator's Themes section. The uploaded theme is extracted to its own
directory under `custom/templates/`.

The source HTML/CSS files are retained as authoring references. TxWiki continues
to render its bundled application shell; uploaded HTML is never executed or
served. The theme's active appearance comes from its validated, scoped
`theme.css`. Do not add JavaScript, secrets, or remote assets.

Installed theme ZIPs must contain `settings.json` and `theme.css` at the root.
Optional files are `preview.png`, files under `assets/`, and the two public
references under `source/public/`.
