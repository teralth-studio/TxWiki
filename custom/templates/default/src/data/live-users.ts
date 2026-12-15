import { sessionUser } from "@/lib/session";
import type { User } from "./users";

export type ServerPost = { id: string; author_id: number; username: string; body: string; created_at: string; replies?: ServerPost[] };
export function serverUser(row: Record<string, unknown>): User {
  const base = sessionUser(row);
  const avatar = typeof row["avatar"] === "string" && /^\/media\/[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/.test(row["avatar"]) ? row["avatar"] : "";
  const banner = typeof row["banner"] === "string" && /^\/api\/users\/\d+\/banner$/.test(row["banner"]) ? row["banner"] : "";
  return {
    ...base, avatar, banner,
    bio: typeof row["biography"] === "string" ? row["biography"] : "",
    joined: typeof row["joinedAt"] === "string" ? row["joinedAt"] : "",
    lastActive: typeof row["lastSeen"] === "string" ? row["lastSeen"] : "",
    followers: Number(row["followers"]) || 0, following: Number(row["following"]) || 0,
    publicProfile: row["isPublic"] === true, isFollowing: row["isFollowing"] === true, canPost: row["canPost"] === true, isOwner: row["isOwner"] === true,
    visibility: {
      name: Boolean(row["fullName"]), email: Boolean(row["email"]), avatar: Boolean(avatar), role: Boolean(row["role"]),
      joined: Boolean(row["joinedAt"]), lastActive: Boolean(row["lastSeen"]), followers: row["showFollowers"] === true, activity: row["showActivity"] === true,
    },
  };
}
export function postAuthor(post: ServerPost) {
  return serverUser({ id: post.author_id, username: post.username });
}
