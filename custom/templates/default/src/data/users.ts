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
  permissions?: string[] | undefined;
  username: string;
  name: string;
  email: string;
  role: string;
  /** Hue of the illustrated avatar; omitted = no photo, initials are shown. */
  avatar?: string;
  color?: string;
  cover?: "grid" | "waves";
  banner?: string;
  isFollowing?: boolean;
  canPost?: boolean;
  isOwner?: boolean;
  bio?: string;
  joined: string;
  lastActive: string;
  followers: number;
  following: number;
  publicProfile: boolean;
  feed: "everyone" | "followers" | "nobody";
  visibility: Visibility;
};

import { localImage, text } from "@/lib/presentation";

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => word.charAt(0).toLocaleUpperCase()).join("");
}

export function toUser(value: Record<string, unknown>): User {
  const roles: Record<string, Role> = { administrator: "Administrador", editor: "Editor" };
  const feed = value["feedPermission"];
  return {
    id: String(value["id"] ?? ""), username: text(value["username"]),
    permissions: Array.isArray(value["permissions"]) ? value["permissions"].filter((permission): permission is string => typeof permission === "string") : undefined,
    name: text(value["fullName"]) || text(value["name"]) || text(value["username"]),
    email: text(value["email"]), role: text(value["roleName"]) || roles[text(value["role"])] || text(value["role"]) || "Miembro",
    avatar: localImage(value["avatar"]), banner: localImage(value["banner"]),
    bio: text(value["biography"]) || text(value["bio"]),
    joined: text(value["createdAt"]) || text(value["joinedAt"]), lastActive: text(value["lastActive"]),
    followers: Number(value["followers"]) || 0, following: Number(value["following"]) || 0,
    publicProfile: value["isPublic"] !== false, feed: feed === "everyone" || feed === "followers" ? feed : "nobody",
    visibility: {
      name: Boolean(value["fullName"] || value["name"]), email: Boolean(value["email"]), avatar: Boolean(value["avatar"]),
      role: Boolean(value["role"]), joined: Boolean(value["createdAt"] || value["joinedAt"]),
      lastActive: Boolean(value["lastActive"]), followers: value["followers"] !== undefined, activity: Boolean(value["showActivity"]),
    },
    canPost: value["canPost"] === true, isFollowing: value["isFollowing"] === true, isOwner: value["isOwner"] === true,
  };
}
export type Post = { id: string; author: User; date: string; text: string; replies: Post[] };
export type Activity = { id: string; date: string; verb: "edited" | "created" | "commented" | "followed"; target: string; to?: string };

export function profileName(username: string, fallback: string) {
  if (!/^[\p{L}\p{N}_-]{2,60}$/u.test(username)) return fallback;
  return /^\d+$/.test(username) ? "@" + username : username;
}
