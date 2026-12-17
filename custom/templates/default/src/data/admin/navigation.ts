export const ADMIN_GROUPS = [
 {title:'General',items:[{title:'Overview',path:'/admin',icon:'overview'}]},
 {title:'Contenido',items:[{title:'Espacios del sitio',path:'/admin/spaces',icon:'spaces'},{title:'Páginas',path:'/admin/pages',icon:'pages'},{title:'Categorías',path:'/admin/categories',icon:'categories'}]},
 {title:'Apariencia',items:[{title:'Temas',path:'/admin/themes',icon:'themes'},{title:'Personalización',path:'/admin/personalization',icon:'personalization'},{title:'Diseño',path:'/admin/layout',icon:'layout'},{title:'Página de mantenimiento',path:'/admin/wip',icon:'wip'}]},
 {title:'Ajustes',items:[{title:'General',path:'/admin/settings',icon:'settings'},{title:'Usuarios',path:'/admin/users',icon:'users'},{title:'Roles',path:'/admin/roles',icon:'roles'},{title:'Idiomas',path:'/admin/languages',icon:'languages'},{title:'Captcha',path:'/admin/captcha',icon:'captcha'},{title:'Correo',path:'/admin/smtp',icon:'smtp'},{title:'Conexiones',path:'/admin/connections',icon:'connections'}]},
 {title:'Sistema',items:[{title:'Registros',path:'/admin/logs',icon:'logs'},{title:'Trabajos',path:'/admin/jobs',icon:'jobs'},{title:'Proxy inverso',path:'/admin/proxy',icon:'proxy'},{title:'Copias de seguridad',path:'/admin/backups',icon:'backups'},{title:'Actualizaciones',path:'/admin/updates',icon:'updates'}]},
 {title:'Analytics',items:[{title:'Google Analytics',path:'/admin/analytics',icon:'analytics'},{title:'SEO',path:'/admin/seo',icon:'seo'},{title:'Sitemap',path:'/admin/sitemap',icon:'sitemap'},{title:'Robots',path:'/admin/robots',icon:'robots'},{title:'Estadísticas',path:'/admin/statistics',icon:'statistics'}]},
] as const;
export const ADMIN_ITEMS = ADMIN_GROUPS.flatMap<typeof ADMIN_GROUPS[number]['items'][number]>(g=>[...g.items]);
export const ADMIN_NAVIGATION_PERMISSIONS: Record<typeof ADMIN_ITEMS[number]['icon'], readonly string[]> = {
  overview: ['admin.view'],
  spaces: ['spaces.create', 'spaces.edit', 'spaces.delete'],
  pages: ['admin.view'],
  categories: ['categories.create_edit', 'categories.delete'],
  themes: ['themes.manage'],
  personalization: ['settings.identity'],
  layout: ['settings.sidebar_label', 'settings.support', 'header_links.create_edit', 'header_links.delete'],
  wip: ['settings.identity'],
  settings: ['settings.identity', 'settings.support'],
  users: ['users.registration', 'users.create', 'users.edit', 'users.delete', 'users.role', 'users.reset_password'],
  roles: ['roles.manage'],
  languages: ['languages.create', 'languages.edit', 'languages.delete'],
  captcha: ['captcha.configure'],
  smtp: [],
  connections: ['connections.manage'],
  logs: ['logs.view'],
  jobs: ['logs.view'],
  proxy: ['reverse_proxy.configure'],
  backups: ['backups.import', 'backups.export', 'backups.schedule'],
  updates: ['updates.install'],
  analytics: ['settings.seo'],
  seo: ['settings.seo'],
  sitemap: ['settings.seo'],
  robots: ['settings.seo'],
  statistics: ['admin.view'],
};
export type AdminView = typeof ADMIN_GROUPS[number]['items'][number]['icon'] | 'header-links' | 'support-card' | 'page-new' | 'page-edit' | 'user-new' | 'catalog';
export const EXTRA_TITLES = {'header-links':'Navegación','support-card':'Bloque de soporte','page-new':'Crear página','page-edit':'Editar página','user-new':'Agregar usuario',catalog:'Catálogo de integración'};
export function viewTitle(view:AdminView):string { return ADMIN_ITEMS.find(i=>i.icon===view)?.title ?? EXTRA_TITLES[view as keyof typeof EXTRA_TITLES] ?? view; }
