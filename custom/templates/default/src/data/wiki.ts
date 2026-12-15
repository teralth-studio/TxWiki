// Sample wiki content. TxWiki replaces this with its own content API.
export type Block =
  | { t: "h"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string }
  | { t: "p"; text: string }
  | { t: "ul" | "ol"; items: string[] }
  | { t: "code"; lang: string; code: string; name?: string }
  | { t: "callout"; kind: "info" | "success" | "warning" | "error"; title: string; text: string }
  | { t: "steps"; items: { title: string; text: string }[] }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "cards"; items: { title: string; text: string; to: string }[] }
  | { t: "endpoint"; method: "GET" | "POST" | "PUT" | "DELETE"; path: string; summary: string };

export type Attachment = { url?:string; name: string; size: string; kind: "pdf" | "zip" | "file" };
export type Page = {
  id?: number;
  html?: string;
  authorName?: string | undefined;
  categoryTrail?: string[];
  neighbours?: { prev?: { path: string; title: string } | undefined; next?: { path: string; title: string } | undefined };
  myReaction?: string | null | undefined;
  redirect?: string | undefined;
  path: string;
  space: string;
  kind: "article" | "cover" | "flat";
  title: string;
  summary: string;
  tags: string[];
  updatedBy: string;
  updatedAt: string;
  wip?: boolean;
  attachments?: Attachment[];
  reactions: [number, number, number];
  /** Special body rendered by a component instead of blocks. */
  body?: "catalog";
  blocks: Block[];
};

export type TreeNode = { logo?:string; expanded?:boolean; title: string; path?: string; icon?: string; children?: TreeNode[] };
export type Space = {
  logo?:string;
  slug: string;
  name: string;
  description: string;
  /** "logo" = uploaded logo, "icon" = picked icon, "none" = initials fallback */
  mark: "logo" | "icon" | "none";
  icon?: string;
  home: string;
  tree: TreeNode[];
};

export const SPACES: Space[] = [
  {
    slug: "",
    name: "TxWiki Docs",
    description: "Instalación, configuración y uso diario de la wiki.",
    mark: "logo",
    home: "",
    tree: [
      {
        title: "Primeros pasos",
        children: [
          { title: "Introducción", path: "", icon: "book" },
          { title: "Instalación", path: "instalacion", icon: "download" },
          { title: "Configuración inicial", path: "configuracion", icon: "sliders" },
        ],
      },
      {
        title: "Uso",
        children: [
          { title: "Espacios y páginas", path: "espacios-y-paginas", icon: "layers" },
          { title: "Búsqueda", path: "busqueda", icon: "search" },
          {
            title: "Permisos y roles",
            icon: "shield",
            path: "permisos",
            children: [
              { title: "Visibilidad de espacios", path: "visibilidad" },
            ],
          },
        ],
      },
      {
        title: "Operación",
        children: [
          { title: "Copias de seguridad", path: "copias-de-seguridad", icon: "archive" },
          { title: "Actualizaciones", path: "actualizaciones", icon: "refresh" },
        ],
      },
    ],
  },
  {
    slug: "autoria",
    name: "Guía de autoría",
    description: "Cómo escribir, estructurar y revisar artículos con el editor.",
    mark: "icon",
    icon: "pen",
    home: "autoria",
    tree: [
      {
        title: "Escribir",
        children: [
          { title: "Portada", path: "autoria", icon: "home" },
          { title: "Bloques de contenido", path: "autoria/bloques", icon: "blocks" },
          { title: "Escribir con el editor", path: "autoria/editor", icon: "pen" },
        ],
      },
      {
        title: "Guía de estilo",
        children: [
          {
            title: "Tono y voz",
            icon: "message",
            children: [
              {
                title: "Terminología",
                children: [
                  {
                    title: "Glosarios",
                    children: [
                      {
                        title:
                          "Glosario de términos recomendados para documentación técnica multilingüe y sus excepciones más habituales",
                        path: "autoria/glosario",
                      },
                      { title: "Siglas", path: "autoria/siglas" },
                    ],
                  },
                ],
              },
            ],
          },
          { title: "Nombres_de_archivo_y_rutas_sin_espacios_muy_largos.md", path: "autoria/nombres", icon: "file" },
        ],
      },
    ],
  },
  {
    slug: "api",
    name: "Referencia API",
    description: "Endpoints REST, autenticación y códigos de error.",
    mark: "icon",
    icon: "braces",
    home: "api",
    tree: [
      {
        title: "REST",
        children: [
          { title: "Portada", path: "api", icon: "home" },
          { title: "Autenticación", path: "api/autenticacion", icon: "key" },
          { title: "Páginas", path: "api/paginas", icon: "file" },
          { title: "Errores", path: "api/errores", icon: "alert" },
        ],
      },
    ],
  },
  {
    slug: "laboratorio",
    name: "Laboratorio",
    description: "Espacio recién creado, todavía sin páginas publicadas.",
    mark: "none",
    home: "laboratorio",
    tree: [],
  },
];

const P = (p: Omit<Page, "reactions" | "kind"> & Partial<Pick<Page, "reactions" | "kind">>): Page => ({
  kind: "article",
  reactions: [12, 2, 1],
  ...p,
});

const pages: Page[] = [
  P({
    path: "",
    space: "",
    title: "Introducción a TxWiki",
    summary: "Qué es TxWiki, cómo se organiza y por dónde empezar a leer.",
    tags: ["inicio", "conceptos"],
    updatedBy: "1",
    updatedAt: "2026-12-08T15:42:00Z",
    reactions: [86, 7, 2],
    attachments: [{ name: "txwiki-guia-rapida.pdf", size: "1,2 MB", kind: "pdf" }],
    blocks: [
      { t: "p", text: "TxWiki es una wiki de documentación **multiespacio**: cada proyecto vive en su propio espacio, con su árbol de páginas, sus permisos y su portada. Esta documentación explica cómo instalarla, configurarla y mantenerla." },
      { t: "callout", kind: "info", title: "Lectura sin cuenta", text: "Todo el contenido público puede leerse y buscarse sin iniciar sesión. Pulsa `Ctrl/Cmd + K` para buscar desde cualquier página." },
      { t: "h", level: 2, text: "Cómo se organiza" },
      { t: "p", text: "La documentación se divide en espacios. El espacio principal se sirve desde la raíz del sitio; el resto usa su propio prefijo, por ejemplo `/api` o `/autoria`." },
      { t: "cards", items: [
        { title: "Instalación", text: "Requisitos, descarga y primer arranque.", to: "instalacion" },
        { title: "Espacios y páginas", text: "Estructura, árbol y portadas.", to: "espacios-y-paginas" },
        { title: "Permisos y roles", text: "Quién puede leer y editar.", to: "permisos" },
        { title: "Referencia API", text: "Endpoints REST y autenticación.", to: "api" },
      ] },
      { t: "h", level: 2, text: "Conceptos básicos" },
      { t: "h", level: 3, text: "Espacio" },
      { t: "p", text: "Un espacio agrupa páginas relacionadas y define quién puede verlas. Tiene nombre, logo o icono, y una portada opcional." },
      { t: "h", level: 3, text: "Página" },
      { t: "p", text: "Una página es un artículo con título, contenido enriquecido, etiquetas y adjuntos. Las páginas se ordenan en categorías y subcategorías dentro del árbol." },
      { t: "h", level: 4, text: "Páginas planas" },
      { t: "p", text: "Las páginas publicadas desde Navigation, como [Acerca de](acerca), se muestran sin árbol editorial ni reacciones." },
      { t: "h", level: 3, text: "Rol" },
      { t: "table", head: ["Rol", "Lee", "Edita", "Administra"], rows: [["Visitante", "Contenido público", "—", "—"], ["Miembro", "Público y espacios asignados", "—", "—"], ["Editor", "Todo lo asignado", "Páginas de sus espacios", "—"], ["Administrador", "Todo", "Todo", "Sitio, usuarios y espacios"]] },
      { t: "h", level: 2, text: "Primeros diez minutos" },
      { t: "steps", items: [
        { title: "Instala la aplicación", text: "Sigue la guía de [instalación](instalacion) para tu servidor." },
        { title: "Crea tu primer espacio", text: "Asigna un nombre, un prefijo de ruta y un icono." },
        { title: "Publica una página", text: "Escribe con el editor, añade etiquetas y publica." },
      ] },
      { t: "h", level: 2, text: "Convenciones de esta documentación" },
      { t: "ul", items: ["Los comandos se escriben para una terminal POSIX.", "Las rutas del sitio empiezan por `/`.", "Los valores que debes sustituir aparecen entre `<ángulos>`."] },
      { t: "code", lang: "bash", code: "# Comprueba la versión instalada\nphp txwiki version\n# TxWiki 3.4.1 (build 2026-11-30)" },
      { t: "h", level: 2, text: "Siguientes pasos" },
      { t: "p", text: "Si vas a escribir contenido, continúa con la [Guía de autoría](autoria). Si integras TxWiki con otros sistemas, consulta la [Referencia API](api)." },
    ],
  }),
  P({
    path: "instalacion",
    space: "",
    title: "Instalación",
    summary: "Requisitos del servidor, descarga y primer arranque.",
    tags: ["instalación", "servidor"],
    updatedBy: "1",
    updatedAt: "2026-12-02T13:37:00Z",
    attachments: [
      { name: "txwiki-3.4.1.zip", size: "18,4 MB", kind: "zip" },
      { name: "SHA256SUMS", size: "412 B", kind: "file" },
    ],
    blocks: [
      { t: "p", text: "TxWiki se ejecuta en cualquier servidor con PHP 8.2 o superior y una base de datos MySQL o MariaDB." },
      { t: "h", level: 2, text: "Requisitos" },
      { t: "table", head: ["Componente", "Mínimo", "Recomendado"], rows: [["PHP", "8.2", "8.3 con OPcache"], ["Base de datos", "MySQL 8.0 / MariaDB 10.6", "MariaDB 11"], ["Memoria", "256 MB", "512 MB"], ["Extensiones", "`pdo_mysql`, `mbstring`, `intl`", "+ `gd`, `zip`"]] },
      { t: "h", level: 2, text: "Descarga" },
      { t: "code", lang: "bash", code: "curl -LO https://downloads.txwiki.example/txwiki-3.4.1.zip\nsha256sum -c SHA256SUMS\nunzip txwiki-3.4.1.zip -d /var/www/txwiki" },
      { t: "callout", kind: "warning", title: "Permisos de escritura", text: "El servidor web necesita escribir en `storage/` y `custom/`. No concedas escritura al resto del árbol." },
      { t: "h", level: 2, text: "Configuración del servidor web" },
      { t: "code", lang: "nginx", name: "txwiki.conf", code: "server {\n  listen 443 ssl;\n  server_name docs.example.org;\n  root /var/www/txwiki/public;\n\n  location / {\n    try_files $uri /index.php?$query_string;\n  }\n}" },
      { t: "h", level: 2, text: "Primer arranque" },
      { t: "steps", items: [
        { title: "Abre el sitio", text: "Visita la dirección configurada; el asistente comprobará los requisitos." },
        { title: "Conecta la base de datos", text: "Introduce host, nombre y credenciales." },
        { title: "Crea la cuenta inicial", text: "Será la primera cuenta con rol de administrador." },
      ] },
      { t: "h", level: 2, text: "Problemas frecuentes" },
      { t: "h", level: 3, text: "Página en blanco tras instalar" },
      { t: "p", text: "Revisa `storage/logs/app.log`. Casi siempre falta una extensión de PHP o los permisos de `storage/`." },
      { t: "h", level: 3, text: "Error 502 detrás de un proxy" },
      { t: "p", text: "Comprueba que el proxy reenvía las cabeceras `X-Forwarded-Proto` y `Host`." },
    ],
  }),
  P({
    path: "configuracion",
    space: "",
    title: "Configuración inicial",
    summary: "Nombre del sitio, idioma por defecto, enlaces de cabecera y pie.",
    tags: ["configuración"],
    updatedBy: "2",
    updatedAt: "2026-11-18T10:00:00Z",
    blocks: [
      { t: "p", text: "Tras instalar, define la identidad del sitio y la navegación que verán los lectores." },
      { t: "h", level: 2, text: "Identidad" },
      { t: "ul", items: ["**Nombre** y logo de la wiki.", "**Idioma por defecto** y lista de idiomas disponibles.", "**Zona horaria** usada para mostrar fechas a visitantes."] },
      { t: "h", level: 2, text: "Enlaces de cabecera" },
      { t: "p", text: "Cada enlace admite icono, etiqueta traducida y un destino interno o externo. Se muestran en el orden configurado." },
      { t: "code", lang: "json", name: "navigation.json", code: "[\n  { \"label\": { \"es\": \"Guía de autoría\", \"en\": \"Authoring guide\" }, \"icon\": \"pen\", \"to\": \"/autoria\" },\n  { \"label\": { \"es\": \"Estado\", \"en\": \"Status\" }, \"icon\": \"activity\", \"href\": \"https://status.example.org\" }\n]" },
      { t: "h", level: 2, text: "Pie de página" },
      { t: "p", text: "El pie muestra el copyright, un texto libre, enlaces y el tiempo de carga de la página." },
      { t: "callout", kind: "success", title: "Cambios inmediatos", text: "Los cambios de navegación se aplican sin reiniciar el servidor." },
    ],
  }),
  P({
    path: "espacios-y-paginas",
    space: "",
    title: "Espacios y páginas",
    summary: "Cómo se estructuran los espacios, sus árboles y sus portadas.",
    tags: ["conceptos", "espacios"],
    updatedBy: "1",
    updatedAt: "2026-11-25T09:10:00Z",
    blocks: [
      { t: "p", text: "Un espacio es un contenedor de páginas con su propio árbol de navegación. Puedes [explorar todos los espacios](espacios) disponibles." },
      { t: "h", level: 2, text: "Rutas" },
      { t: "table", head: ["Ruta", "Muestra"], rows: [["`/`", "Portada del espacio principal"], ["`/:espacio`", "Portada de un espacio"], ["`/:espacio/:pagina`", "Artículo dentro de un espacio"]] },
      { t: "h", level: 2, text: "Árbol de páginas" },
      { t: "p", text: "Las categorías raíz agrupan páginas; las subcategorías pueden plegarse. Cada página puede llevar un icono." },
      { t: "h", level: 2, text: "Portadas" },
      { t: "p", text: "La portada resume el espacio y enlaza a sus páginas principales. Si un espacio no tiene páginas, se muestra un estado vacío." },
    ],
  }),
  P({
    path: "busqueda",
    space: "",
    title: "Búsqueda",
    summary: "Buscar por título, contenido y etiquetas con el teclado.",
    tags: ["búsqueda", "atajos"],
    updatedBy: "5",
    updatedAt: "2026-11-21T11:11:00Z",
    blocks: [
      { t: "p", text: "La búsqueda se abre con el botón «Buscar…» o con `Ctrl/Cmd + K` desde cualquier página." },
      { t: "h", level: 2, text: "Atajos" },
      { t: "table", head: ["Tecla", "Acción"], rows: [["`↑` `↓`", "Moverse por los resultados"], ["`Enter`", "Abrir el resultado seleccionado"], ["`Esc`", "Cerrar y devolver el foco"]] },
      { t: "h", level: 2, text: "Filtrar por etiqueta" },
      { t: "p", text: "Selecciona una etiqueta bajo el campo para limitar los resultados a las páginas que la usan." },
    ],
  }),
  P({
    path: "permisos",
    space: "",
    title: "Permisos y roles",
    summary: "Roles disponibles y qué puede hacer cada uno.",
    tags: ["permisos", "conceptos"],
    updatedBy: "1",
    updatedAt: "2026-12-07T16:00:00Z",
    blocks: [
      { t: "p", text: "Los permisos se asignan por rol y por espacio. Un usuario puede tener roles distintos en espacios distintos." },
      { t: "h", level: 2, text: "Roles" },
      { t: "ol", items: ["**Miembro**: lee los espacios asignados.", "**Editor**: crea y edita páginas en sus espacios.", "**Administrador**: gestiona el sitio, los usuarios y todos los espacios."] },
      { t: "h", level: 2, text: "Acceso restringido" },
      { t: "p", text: "Si un lector abre una página sin permiso verá un aviso de acceso restringido, sin detalles del contenido." },
      { t: "callout", kind: "error", title: "No compartas enlaces privados", text: "Los enlaces a páginas privadas no conceden acceso por sí solos." },
    ],
  }),
  P({
    path: "visibilidad",
    space: "",
    title: "Visibilidad de espacios",
    summary: "Espacios públicos, internos y privados.",
    tags: ["permisos", "espacios"],
    updatedBy: "2",
    updatedAt: "2026-10-30T14:00:00Z",
    blocks: [
      { t: "p", text: "Cada espacio tiene un nivel de visibilidad que determina quién lo ve en el selector y en la búsqueda." },
      { t: "table", head: ["Nivel", "Quién lo ve"], rows: [["Público", "Cualquier visitante"], ["Interno", "Usuarios con sesión"], ["Privado", "Solo miembros asignados"]] },
    ],
  }),
  P({
    path: "copias-de-seguridad",
    space: "",
    title: "Copias de seguridad",
    summary: "Qué respaldar y cómo restaurar una instancia.",
    tags: ["operación", "servidor"],
    updatedBy: "2",
    updatedAt: "2026-11-27T16:45:00Z",
    blocks: [
      { t: "p", text: "Una copia completa incluye la base de datos y los directorios `storage/` y `custom/`." },
      { t: "code", lang: "bash", name: "backup.sh", code: "#!/usr/bin/env bash\nset -euo pipefail\nstamp=$(date +%F)\nmysqldump txwiki | gzip > \"/backups/db-$stamp.sql.gz\"\ntar czf \"/backups/files-$stamp.tgz\" storage custom" },
      { t: "h", level: 2, text: "Restaurar" },
      { t: "steps", items: [{ title: "Detén el tráfico", text: "Activa el modo de mantenimiento." }, { title: "Restaura datos y archivos", text: "Importa el volcado y descomprime los directorios." }, { title: "Verifica", text: "Abre la wiki y revisa una página con adjuntos." }] },
    ],
  }),
  P({
    path: "actualizaciones",
    space: "",
    title: "Actualizaciones",
    summary: "Cómo actualizar entre versiones menores y mayores.",
    tags: ["operación"],
    updatedBy: "1",
    updatedAt: "2026-12-05T18:20:00Z",
    wip: true,
    blocks: [
      { t: "p", text: "Las versiones menores se aplican sin cambios de esquema. Las mayores pueden requerir pasos manuales." },
      { t: "h", level: 2, text: "Antes de actualizar" },
      { t: "ul", items: ["Haz una [copia de seguridad](copias-de-seguridad).", "Lee el registro de cambios de la versión.", "Prueba en un entorno de preproducción."] },
      { t: "h", level: 2, text: "Migración desde 2.x" },
      { t: "p", text: "Esta sección está en redacción." },
    ],
  }),
  // ---- Authoring space
  P({
    path: "autoria",
    space: "autoria",
    kind: "cover",
    title: "Guía de autoría",
    summary: "Todo lo necesario para escribir, estructurar y revisar artículos.",
    tags: ["autoría"],
    updatedBy: "1",
    updatedAt: "2026-12-07T10:12:00Z",
    blocks: [
      { t: "p", text: "Esta guía reúne las convenciones de escritura del proyecto y muestra cada bloque que el editor puede producir." },
      { t: "cards", items: [
        { title: "Bloques de contenido", text: "Artículo largo con todos los bloques, de principio a fin.", to: "autoria/bloques" },
        { title: "Escribir con el editor", text: "Barra, atajos y comandos con barra.", to: "autoria/editor" },
        { title: "Glosario", text: "Términos recomendados y excepciones.", to: "autoria/glosario" },
      ] },
    ],
  }),
  P({
    path: "autoria/bloques",
    space: "autoria",
    title: "Bloques de contenido",
    summary: "Artículo de demostración con cada bloque editorial que el lector puede ver.",
    tags: ["autoría", "bloques", "referencia"],
    updatedBy: "1",
    updatedAt: "2026-12-07T10:12:00Z",
    reactions: [41, 3, 0],
    attachments: [{ name: "TINIMCE_TEST.md", size: "24 KB", kind: "file" }],
    body: "catalog",
    blocks: [],
  }),
  P({
    path: "autoria/editor",
    space: "autoria",
    title: "Escribir con el editor",
    summary: "La barra de herramientas, los atajos y los comandos con barra.",
    tags: ["autoría", "atajos"],
    updatedBy: "2",
    updatedAt: "2026-11-12T10:00:00Z",
    blocks: [
      { t: "p", text: "El editor guarda automáticamente mientras escribes y permite insertar cualquier bloque con `/`." },
      { t: "h", level: 2, text: "Comandos con barra" },
      { t: "table", head: ["Comando", "Inserta"], rows: [["`/aviso`", "Aviso de información"], ["`/codigo`", "Bloque de código"], ["`/tabla`", "Tabla de 3 × 3"], ["`/pasos`", "Lista de pasos"]] },
      { t: "h", level: 2, text: "Fórmulas" },
      { t: "p", text: "Dentro de una fórmula, `Mayús + Intro` añade una línea y un doble `Intro` sale del bloque." },
    ],
  }),
  P({
    path: "autoria/glosario",
    space: "autoria",
    title: "Glosario de términos recomendados para documentación técnica multilingüe y sus excepciones más habituales",
    summary: "Lista de términos y sus equivalentes preferidos.",
    tags: ["autoría", "estilo"],
    updatedBy: "3",
    updatedAt: "2026-09-02T10:00:00Z",
    blocks: [
      { t: "p", text: "Usa siempre el término de la primera columna. Las excepciones se indican de forma expresa." },
      { t: "table", head: ["Preferido", "Evitar", "Excepción"], rows: [["iniciar sesión", "loguearse", "—"], ["espacio", "workspace", "Nombres de producto"], ["etiqueta", "tag", "Atributos HTML"], ["copia de seguridad", "backup", "Nombres de archivo"]] },
    ],
  }),
  P({
    path: "autoria/siglas",
    space: "autoria",
    title: "Siglas",
    summary: "Cuándo desarrollar una sigla y cómo escribirla.",
    tags: ["estilo"],
    updatedBy: "3",
    updatedAt: "2026-08-11T10:00:00Z",
    blocks: [
      { t: "p", text: "Desarrolla la sigla la primera vez que aparece en cada página: «autenticación en dos pasos (2FA)»." },
    ],
  }),
  P({
    path: "autoria/nombres",
    space: "autoria",
    title: "Nombres_de_archivo_y_rutas_sin_espacios_muy_largos.md",
    summary: "Convención para nombres de archivo y rutas.",
    tags: ["estilo"],
    updatedBy: "5",
    updatedAt: "2026-07-01T10:00:00Z",
    blocks: [
      { t: "p", text: "Los nombres de archivo usan minúsculas y guiones. Las rutas largas como `custom/templates/default/partials/navigation/sidebar-tree-item.html` deben poder envolver sin romper el diseño." },
    ],
  }),
  // ---- API space
  P({
    path: "api",
    space: "api",
    kind: "cover",
    title: "Referencia API",
    summary: "Interfaz REST para leer y publicar contenido.",
    tags: ["api"],
    updatedBy: "2",
    updatedAt: "2026-11-29T09:00:00Z",
    blocks: [
      { t: "p", text: "La API REST expone espacios, páginas y búsqueda. Todas las respuestas son JSON y usan UTF-8." },
      { t: "code", lang: "bash", code: "curl https://docs.example.org/api/v1/spaces \\\n  -H \"Authorization: Bearer <token>\"" },
      { t: "cards", items: [
        { title: "Autenticación", text: "Tokens personales y cabeceras.", to: "api/autenticacion" },
        { title: "Páginas", text: "Leer, crear y actualizar páginas.", to: "api/paginas" },
        { title: "Errores", text: "Códigos y formato de error.", to: "api/errores" },
      ] },
    ],
  }),
  P({
    path: "api/autenticacion",
    space: "api",
    title: "Autenticación",
    summary: "Tokens personales y cabecera Authorization.",
    tags: ["api", "seguridad"],
    updatedBy: "2",
    updatedAt: "2026-11-29T09:00:00Z",
    blocks: [
      { t: "p", text: "Cada petición debe incluir un token personal en la cabecera `Authorization`." },
      { t: "code", lang: "http", code: "GET /api/v1/me HTTP/1.1\nHost: docs.example.org\nAuthorization: Bearer txw_live_3f9a…" },
      { t: "callout", kind: "warning", title: "Trata el token como una contraseña", text: "No lo incluyas en repositorios ni en capturas de pantalla." },
      { t: "h", level: 2, text: "Límites" },
      { t: "p", text: "El límite por defecto es de 120 peticiones por minuto. Al superarlo la API responde `429`." },
    ],
  }),
  P({
    path: "api/paginas",
    space: "api",
    title: "Páginas",
    summary: "Endpoints para leer, crear y actualizar páginas.",
    tags: ["api"],
    updatedBy: "2",
    updatedAt: "2026-11-20T09:00:00Z",
    blocks: [
      { t: "endpoint", method: "GET", path: "/api/v1/spaces/{space}/pages", summary: "Lista las páginas de un espacio." },
      { t: "endpoint", method: "POST", path: "/api/v1/spaces/{space}/pages", summary: "Crea una página en borrador." },
      { t: "endpoint", method: "PUT", path: "/api/v1/pages/{id}", summary: "Actualiza título, contenido o etiquetas." },
      { t: "endpoint", method: "DELETE", path: "/api/v1/pages/{id}", summary: "Envía la página a la papelera." },
      { t: "h", level: 2, text: "Ejemplo de respuesta" },
      { t: "code", lang: "json", code: "{\n  \"id\": 482,\n  \"title\": \"Instalación\",\n  \"space\": \"main\",\n  \"tags\": [\"instalación\", \"servidor\"],\n  \"updated_at\": \"2026-12-02T13:37:00Z\"\n}" },
    ],
  }),
  P({
    path: "api/errores",
    space: "api",
    title: "Errores",
    summary: "Códigos HTTP y formato del cuerpo de error.",
    tags: ["api"],
    updatedBy: "2",
    updatedAt: "2026-10-02T09:00:00Z",
    blocks: [
      { t: "table", head: ["Código", "Significado"], rows: [["401", "Falta el token o no es válido"], ["403", "El token no tiene permiso"], ["404", "El recurso no existe"], ["429", "Demasiadas peticiones"], ["500", "Error interno"]] },
    ],
  }),
  P({
    path: "laboratorio",
    space: "laboratorio",
    kind: "cover",
    title: "Laboratorio",
    summary: "Espacio recién creado, todavía sin páginas publicadas.",
    tags: [],
    updatedBy: "2",
    updatedAt: "2026-12-01T09:00:00Z",
    blocks: [],
  }),
  P({
    path: "acerca",
    space: "",
    kind: "flat",
    title: "Acerca de este sitio",
    summary: "Quién mantiene esta documentación y cómo se trata tu información.",
    tags: [],
    updatedBy: "2",
    updatedAt: "2026-06-10T09:00:00Z",
    blocks: [
      { t: "p", text: "Esta documentación la mantiene el equipo del Proyecto TxWiki junto con su comunidad de colaboradores." },
      { t: "h", level: 2, text: "Privacidad" },
      { t: "p", text: "El sitio usa cookies técnicas para recordar tu idioma, tu tema y tu sesión. No se comparten datos con terceros." },
      { t: "h", level: 2, text: "Licencia" },
      { t: "p", text: "Salvo que se indique lo contrario, el contenido se publica bajo licencia CC BY-SA 4.0." },
      { t: "h", level: 2, text: "Contacto" },
      { t: "p", text: "Escribe a `soporte@txwiki.example` para cualquier consulta sobre el contenido." },
    ],
  }),
];

export const PAGES: Record<string, Page> = Object.fromEntries(pages.map((p) => [p.path, p]));
export const PAGE_LIST = pages;

export function getSpace(slug: string): Space | undefined {
  return SPACES.find((s) => s.slug === slug);
}

export function flattenTree(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const walk = (ns: TreeNode[]) =>
    ns.forEach((n) => {
      if (n.path !== undefined) out.push(n.path);
      if (n.children) walk(n.children);
    });
  walk(nodes);
  return out;
}

export function neighbours(page: Page): { prev?: Page; next?: Page } {
  const space = getSpace(page.space);
  if (!space) return {};
  const order = flattenTree(space.tree);
  const i = order.indexOf(page.path);
  if (i < 0) return {};
  const res: { prev?: Page; next?: Page } = {};
  const prev = i > 0 ? PAGES[order[i - 1] ?? "?"] : undefined;
  const next = PAGES[order[i + 1] ?? "?"];
  if (prev) res.prev = prev;
  if (next) res.next = next;
  return res;
}

export const ALL_TAGS = Array.from(new Set(pages.flatMap((p) => p.tags))).sort();

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
