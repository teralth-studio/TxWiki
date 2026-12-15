// Sample people. TxWiki replaces this with its own accounts API.
export type Role = "Administrador" | "Editor" | "Miembro";
export type Visibility = {
  name: boolean;
  email: boolean;
  avatar: boolean;
  role: boolean;
  joined: boolean;
  lastActive: boolean;
  followers: boolean;
  activity: boolean;
};
export type User = {
  id: string;
  username: string;
  name: string;
  email: string;
  role: Role;
  /** Hue of the illustrated avatar; omitted = no photo, initials are shown. */
  photo?: number;
  avatar?: string;
  banner?: string;
  isFollowing?: boolean;
  isOwner?: boolean;
  canPost?: boolean;
  twoFactorEnabled?: boolean;
  cover?: "grid" | "waves";
  bio?: string;
  joined: string;
  lastActive: string;
  followers: number;
  following: number;
  publicProfile: boolean;
  feed: "everyone" | "followers" | "nobody";
  visibility: Visibility;
};

const all: Visibility = {
  name: true,
  email: true,
  avatar: true,
  role: true,
  joined: true,
  lastActive: true,
  followers: true,
  activity: true,
};

const list: User[] = [
  {
    id: "1",
    username: "martaq",
    name: "Marta Quiroga",
    email: "marta.quiroga@txwiki.example",
    role: "Editor",
    photo: 200,
    cover: "grid",
    bio: "<p>Redactora técnica en el equipo de plataforma. Mantengo las guías de <strong>instalación</strong> y la referencia de permisos.</p><ul><li>Zona horaria: Europa/Madrid</li><li>Idiomas: español, inglés</li></ul>",
    joined: "2023-03-14T09:20:00Z",
    lastActive: "2026-12-08T15:42:00Z",
    followers: 48,
    following: 17,
    publicProfile: true,
    feed: "followers",
    visibility: { ...all, email: false },
  },
  {
    id: "2",
    username: "ikerl",
    name: "Iker Landa",
    email: "iker@txwiki.example",
    role: "Administrador",
    photo: 30,
    cover: "waves",
    bio: "<p>Administro la instancia de documentación y reviso los cambios de la <a href=\"/api\">referencia de la API</a>. Si algo no carga, probablemente ya lo estoy mirando.</p>",
    joined: "2022-11-02T12:00:00Z",
    lastActive: "2026-12-08T11:05:00Z",
    followers: 132,
    following: 9,
    publicProfile: true,
    feed: "everyone",
    visibility: all,
  },
  {
    id: "3",
    username: "maximiliana_fernandez_villaverde_docs",
    name: "Maximiliana Fernández-Villaverde de la Concepción y Ruiz-Goikoetxea",
    email: "maximiliana@txwiki.example",
    role: "Miembro",
    joined: "2025-06-21T08:00:00Z",
    lastActive: "2026-11-30T19:30:00Z",
    followers: 0,
    following: 0,
    publicProfile: true,
    feed: "nobody",
    visibility: { ...all, email: false, role: false, lastActive: false, followers: false, activity: false },
  },
  {
    id: "4",
    username: "sofiab",
    name: "Sofía Brandt",
    email: "sofia@txwiki.example",
    role: "Editor",
    photo: 320,
    joined: "2024-01-09T08:00:00Z",
    lastActive: "2026-12-01T10:00:00Z",
    followers: 12,
    following: 30,
    publicProfile: false,
    feed: "nobody",
    visibility: all,
  },
];

const extra = [
  "Tomás Arregui",
  "Noa Ferrer",
  "Luca Bianchi",
  "Hannah Vogel",
  "João Teixeira",
  "Aiko Tanaka",
  "Camille Dubois",
  "Pablo Ibáñez",
  "Greta Lindqvist",
  "Omar Haddad",
  "Elena Popescu",
  "Rui Carvalho",
  "Nadia Benali",
  "Daniel Okafor",
];
extra.forEach((name, i) => {
  const username = name.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").replace(" ", ".");
  const u: User = {
    id: String(i + 5),
    username,
    name,
    email: `${username}@txwiki.example`,
    role: i % 4 === 0 ? "Editor" : "Miembro",
    joined: `2024-0${(i % 9) + 1}-1${i % 9}T10:00:00Z`,
    lastActive: `2026-12-0${(i % 7) + 1}T1${i % 9}:00:00Z`,
    followers: (i * 7) % 40,
    following: (i * 3) % 25,
    publicProfile: true,
    feed: "everyone",
    visibility: all,
  };
  if (i % 3 !== 1) u.photo = (i * 47) % 360;
  list.push(u);
});

export const USERS: Record<string, User> = Object.fromEntries(list.map((u) => [u.id, u]));
export const USER_LIST = list;
export const ME_ID = "1";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[1]?.[0] ?? "") : "")).toUpperCase();
}

export type Post = { id: string; author: string; date: string; text: string; replies: { author: string; date: string; text: string }[] };
export const POSTS: Record<string, Post[]> = {
  "1": [
    {
      id: "p1",
      author: "1",
      date: "2026-12-07T16:10:00Z",
      text: "He publicado la revisión de «Permisos y roles». Los ejemplos de visibilidad ahora cubren espacios privados.",
      replies: [
        { author: "2", date: "2026-12-07T17:02:00Z", text: "Revisado. Falta enlazar la tabla de roles desde la portada del espacio." },
      ],
    },
    {
      id: "p2",
      author: "5",
      date: "2026-12-03T09:45:00Z",
      text: "¿Hay fecha para la guía de migración desde 2.x? La necesitamos para planificar el corte de enero.",
      replies: [],
    },
    {
      id: "p3",
      author: "1",
      date: "2026-11-28T12:30:00Z",
      text: "Recordatorio: las capturas de la guía de instalación deben incluir texto alternativo antes de publicarse.",
      replies: [],
    },
  ],
  "2": [
    {
      id: "p4",
      author: "2",
      date: "2026-12-08T08:15:00Z",
      text: "Ventana de mantenimiento el jueves de 22:00 a 22:30 UTC. La wiki quedará en solo lectura.",
      replies: [
        { author: "1", date: "2026-12-08T08:40:00Z", text: "Anotado, aviso al equipo de contenidos." },
        { author: "6", date: "2026-12-08T09:05:00Z", text: "¿Afecta a la búsqueda?" },
      ],
    },
  ],
};

export type Activity = { id: string; date: string; verb: "edited" | "created" | "commented" | "followed"; target: string; to?: string };
export const ACTIVITY: Activity[] = [
  { id: "a1", date: "2026-12-08T15:42:00Z", verb: "edited", target: "Permisos y roles", to: "permisos" },
  { id: "a2", date: "2026-12-07T10:12:00Z", verb: "created", target: "Bloques de contenido", to: "autoria/bloques" },
  { id: "a3", date: "2026-12-05T18:20:00Z", verb: "commented", target: "Actualizaciones", to: "actualizaciones" },
  { id: "a4", date: "2026-12-04T08:01:00Z", verb: "followed", target: "Iker Landa" },
  { id: "a5", date: "2026-12-02T13:37:00Z", verb: "edited", target: "Instalación", to: "instalacion" },
  { id: "a6", date: "2026-11-29T09:00:00Z", verb: "edited", target: "Autenticación", to: "api/autenticacion" },
  { id: "a7", date: "2026-11-27T16:45:00Z", verb: "created", target: "Copias de seguridad", to: "copias-de-seguridad" },
  { id: "a8", date: "2026-11-21T11:11:00Z", verb: "edited", target: "Búsqueda", to: "busqueda" },
];
