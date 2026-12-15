# TxWiki · Diseño completo (wiki pública + panel de administración)

Prototipo de diseño de TxWiki. Es **solo frontend**: los datos son ficticios, las acciones son locales y ningún servicio real se ejecuta. Sirve como referencia visual y como base de código para integrarlo con el backend real de TxWiki.

Documentos de este paquete:

| Archivo | Para qué sirve |
| --- | --- |
| `README.md` | Este documento: cada componente y dónde está. |
| `FUTURAS_MEJORAS.md` | Reglas de diseño e implementación para cualquier cambio o mejora futura. |
| `PROMPT_INSTALACION.md` | Prompt sugerido para pedir la instalación/integración a un desarrollador o agente. |
| `AGENTS.md` | Reglas técnicas del proyecto (en inglés), resumidas en `FUTURAS_MEJORAS.md`. |
| `src/components/admin/README.md` | Guía histórica de integración del panel (anterior a los últimos cambios; ante cualquier diferencia manda este README). |

## 1. Arranque

```sh
bun install      # o npm install
bun run dev      # servidor de desarrollo
bun run build    # compilación
bun run test     # 20 pruebas (reglas del panel, i18n, rutas)
```

Tecnología: React 19 + TypeScript, TanStack Start/Router (rutas por archivo), Tailwind CSS v4, componentes base shadcn/Radix, iconos `lucide-react`, fórmulas con `katex`, avisos con `sonner`. No se incluyen `node_modules` ni la compilación.

## 2. Mapa de carpetas

```text
src/
  styles.css                 Única hoja de estilos global: tokens claro/oscuro, .tx-prose, utilidades tx-*
  routes/                    Una página por archivo (públicas y admin.*)
  components/
    blocks/                  Bloques editoriales COMPARTIDOS por la wiki pública y el panel
    wiki/                    Estructura y página de artículo de la wiki pública
    auth/                    Pantallas de acceso
    settings/                Secciones de ajustes de la cuenta
    profile/                 Perfil público
    editor/                  Editores de la parte pública (bio y editor completo de demo)
    common/                  Piezas comunes de la parte pública (logo, avatar, campos, estados)
    admin/                   Todo el panel de administración + admin.css
    ui/                      Componentes base shadcn (botón, diálogo, menú, popover…)
  content/                   Especímenes del catálogo y renderizador de artículos
  data/                      Datos ficticios públicos (users, site, wiki)
  data/admin/                Datos ficticios y definiciones del panel
  lib/                       Preferencias, idioma y traducciones públicas
  lib/admin/                 Preferencias y traducciones del panel
  test/                      Pruebas
public/                      favicon.svg, robots.txt, admin-media/
```

## 3. Estilos

| Qué | Dónde |
| --- | --- |
| Tokens de color claro (`:root`) y oscuro (`.dark`): superficies, texto, bordes, estados, sintaxis | `src/styles.css` |
| Mapa de tokens a clases Tailwind (`@theme inline`) | `src/styles.css` |
| Utilidades propias `tx-label`, `tx-scroll`, `tx-scroll-x`, `tx-skel` | `src/styles.css` |
| Tipografía y espaciado del contenido editorial (`.tx-prose`) y resaltado de código (`tok-*`) | `src/styles.css` |
| Estilos del panel (`.admin-*`): barra lateral, secciones, tablas, campos, barra de búsqueda, paginación, modales, bloques del editor, menú de inserción | `src/components/admin/admin.css` |
| Fuentes IBM Plex Sans / IBM Plex Mono y script de tema | `src/routes/__root.tsx` |

## 4. Bloques editoriales compartidos — `src/components/blocks/`

Son los mismos componentes en `/admin` y en la wiki pública. **Nunca** debe existir una versión solo-panel o solo-pública de un bloque.

| Archivo | Componentes |
| --- | --- |
| `editor-blocks.tsx` | `EditorBlockView` (dibuja cualquier elemento insertable por nombre), `EDITOR_BLOCK_NAMES`, `hasEditorBlock`, y los bloques `ActionButton`, `SearchField`, `InternalNote`, `AnchorMark`, `Expression`, `IconGlyph`, `Drawing`, `PageEmbed`, `EmbedFrame` |
| `basic.tsx` | `Prose`, `Heading`, `Inline`, `Callout` (info/success/warning/danger con icono), `Spoiler`, `InlineSpoiler`, `Faq`, `Steps`, `Badge`, `FileTree`, `Changelog`, `SyncedTabs`, `Columns`, `LinkCard`, `CardGrid`, `EmbedPage`, `Mention`, `Term`, `VarInput`/`Var`, `ReaderTasks`, `CopyableBlock`, `Countdown` |
| `code.tsx` | `CodeBlock` (resaltado, pestañas, diff, plegado, copiar/descargar), `CodeFile`, `InlineCommand`, `Kbd`, `tokenize` |
| `media.tsx` | `Art`, `Figure`, `Gallery` (con visor), `Compare`, `Hotspots`, `Attachments`, `MediaUnavailable`, `VideoBlock`, `IframeBlock` |
| `data.tsx` | `Endpoint`, `OpenApiGroup`, `Diagram`, `MathInline`, `MathBlock` |

## 5. Wiki pública

| Pieza | Archivo | Componentes |
| --- | --- | --- |
| Marco general | `src/components/wiki/shell.tsx` | `AppFrame`, `SidebarNav`, `AccountMenu`, `SiteFooter`, `PlainMain`, `SpaceMark`, `SidebarSkeleton`, buscador (`useSearchDialog`, Ctrl/Cmd+K), aviso de cookies |
| Página de artículo | `src/components/wiki/page.tsx` | `WikiShell` (tres regiones), `WikiPage` (índice, metadatos, reacciones, anterior/siguiente), `ArticleSkeleton` |
| Acceso | `src/components/auth/screens.tsx` | `LoginScreen`, `RegisterScreen`, `VerifyScreen`, `ResetScreen`, `ChangePasswordScreen`, `TwoFactorScreen`, `AuthCard`, `Captcha`, `PasswordRules`, `CodeInput` |
| Ajustes de la cuenta | `src/components/settings/sections.tsx` | `SummarySection`, `AccountSection`, `PublicSection`, `NotificationsSection`, `ConnectionsSection`, `SecuritySection` (2FA, códigos de respaldo), `SettingsSkeleton` |
| Perfil | `src/components/profile/views.tsx`, `cover.tsx` | `ProfileHeader`, `ProfileAbout`, `ProfilePosts`, `ProfileActivity`, `ProfilePeople`, `ProfileSkeleton`, `ProfileUnavailable`, `ProfileCover` |
| Editores públicos | `src/components/editor/` | `BioEditor`, `FullEditor`, `EditorStates` |
| Comunes | `src/components/common/ui.tsx` | `LogoMark`, `Brand`, `UserAvatar`, `AuthorPill`, `PageLink`, `ScrollRegion`, `CopyButton`, `EmptyState`, `ErrorState`, `RestrictedState`, `Spinner`, `TextField`, `PasswordField`, `PasswordDialog`, `LangMenu`, `ThemeToggle`, `RoleBadge`, `Pill` |
| Iconos de marca | `src/components/common/icons.tsx` | `GitHubIcon`, `GoogleIcon`, `DiscordIcon`, `ProviderIcon`, `NamedIcon` |
| Página de error | `src/components/common/error-page.tsx` | `ErrorScreen` |
| Catálogo y artículos | `src/content/catalog.tsx`, `catalog-views.tsx`, `render.tsx` | `CATALOG` (familias, incluida «Elementos del editor»), `CatalogArticle`, `Blocks` |

### Rutas públicas — `src/routes/`

| URL | Archivo |
| --- | --- |
| `/` | `index.tsx` |
| `/:espacio`, `/:espacio/:pagina` | `$space.index.tsx`, `$space.$page.tsx` |
| `/spaces` | `spaces.tsx` |
| `/login`, `/register`, `/verify`, `/reset`, `/change-password`, `/two-factor` | archivo del mismo nombre |
| `/settings/:seccion` | `settings.tsx`, `settings.index.tsx`, `settings.$section.tsx` |
| `/profile/:id/:pestaña` | `profile.$id.tsx`, `profile.$id.index.tsx`, `profile.$id.$tab.tsx` |
| `/error/:codigo`, `/maintenance` | `error.$code.tsx`, `maintenance.tsx` |
| `/demo`, `/demo/catalog`, `/demo/editor` | `demo.index.tsx`, `demo.catalog.tsx`, `demo.editor.tsx` |
| Raíz (título, fuentes, tema, estados `?state=`) | `__root.tsx` |

`routeTree.gen.ts` se genera solo; no se edita.

## 6. Panel de administración — `/admin`

### Componentes — `src/components/admin/`

| Archivo | Componentes | Qué hace |
| --- | --- | --- |
| `shell.tsx` | `AdminShell`, `Heading`, `SiteLink` | Barra lateral con grupos plegables, bloque de perfil (Ajustes, Administración, Ver perfil, Cerrar sesión con confirmación), barra superior con selector de idioma propio y cambio de tema, pie y panel móvil |
| `ui.tsx` | `Button`, `SaveButton`, `Section`, `Field`, `Toggle`, `Badge`, `Pagination`, `Copy`, `Notice`, `download`, `ConfirmDialog`, `LeaveGuard` | Piezas base. `ConfirmDialog` es la ventana de confirmación; `LeaveGuard` avisa al salir con cambios sin guardar |
| `screens.tsx` | `AdminScreen` | Decide qué pantalla se muestra para cada vista y sus estados |
| `overview.tsx` | `Overview`, `MiniChart` | Resumen general |
| `lists.tsx` | `ListScreen`, `LogsScreen` | Listados con búsqueda y paginación. Espacios y Categorías se crean/editan en ventana emergente. `LogsScreen` es la tabla de Registros (ID, Usuario, Acción, Fecha y hora) |
| `forms.tsx` | `PageForm`, `UserForm`, `WipForm` | Crear/editar página, agregar usuario y Página de mantenimiento (mismo editor que Páginas) |
| `editor.tsx` | `BlockEditor`, `BlockDialog` (+ `InsertMenu` interno) | Editor por bloques: menú de inserción con buscador fijo, separadores por categoría e icono por elemento; botones + y de seis puntos por bloque; diálogos de cada elemento; confirmación al eliminar. `data-tinymce-mount` marca dónde irá el editor real |
| `block-icons.ts` | `blockIcon`, `hasBlockIcon` | Icono de cada elemento del menú de inserción |
| `settings.tsx` | `SettingsScreen`, `DiscoveryScreen`, `UpdatesScreen` | Pantallas de ajustes (SMTP, SEO, Captcha, proxy…), sitemap/robots y actualizaciones |
| `statistics.tsx` | `Statistics` | Estadísticas |
| `admin.css` | — | Estilos `.admin-*` |

### Datos y lógica del panel

| Archivo | Contenido |
| --- | --- |
| `src/data/admin/navigation.ts` | `ADMIN_GROUPS`, `ADMIN_ITEMS`, `viewTitle` (menú y títulos) |
| `src/data/admin/fixtures.ts` | Filas ficticias (`FIXTURES`, `LOGS`, `SERVICES`, `CHART`) y reglas `validSlug`, `canSaveSmtp`, `mayDelete` |
| `src/data/admin/settings.ts` | `SETTINGS` (campos por pantalla) y `MAIL_TEMPLATES` |
| `src/data/admin/blocks.ts` | `BLOCK_SPECS` (elementos del editor por familia), `INITIAL_BLOCKS`, `WIP_BLOCKS` |
| `src/lib/admin/prefs.tsx` | `AdminPrefsProvider`, `useAdmin` (idioma, tema, `t()`) |
| `src/lib/admin/translations.ts` | `ADMIN_EN`: traducciones al inglés con la frase en español como clave |

### Rutas del panel — `src/routes/admin*.tsx`

`admin.tsx` es el marco (contiene `AdminShell`). Cada pantalla es `admin.<nombre>.tsx` → `/admin/<nombre>`:
`index` (resumen), `spaces`, `pages`, `pages_.new`, `pages_.edit.$id`, `categories`, `themes`, `personalization`, `layout`, `wip`, `settings`, `users`, `users_.new`, `roles`, `languages`, `captcha`, `smtp`, `connections`, `logs`, `jobs`, `proxy`, `backups`, `updates`, `analytics`, `seo`, `sitemap`, `robots`, `statistics`, `header-links`, `support-card`, `catalog`.

## 7. Datos ficticios públicos, idioma y pruebas

| Archivo | Contenido |
| --- | --- |
| `src/data/users.ts`, `site.ts`, `wiki.ts` | Personas, sitio, espacios y páginas de muestra |
| `src/lib/prefs.tsx` | `PrefsProvider`, `usePrefs`, `useT`, `useViewState`, `formatDate` |
| `src/lib/i18n.ts`, `i18n-dict.ts` | Traducciones públicas (EN completo; DE/FR/PT parciales) |
| `src/test/admin-rules.test.ts` | Reglas del panel, iconos por elemento, igualdad de bloques panel/público |
| `src/test/i18n.test.ts`, `app-routing.test.tsx` | Traducciones y rutas |

## 8. Qué es simulado

Todo: inicio de sesión, 2FA, correos, SMTP, copias de seguridad, actualizaciones, estadísticas e incrustaciones (YouTube, Figma, Jira… son vistas de muestra). Personas, avatares y contenidos son ficticios. Las pantallas de ajustes del panel y los formularios en línea de las listas aún no avisan al salir con cambios sin guardar.
