import { getSession } from "@wiki-client/api";
import type { User } from "@/data/users";

export const sessionQuery = { queryKey: ["txwiki-session"], queryFn: getSession, staleTime: 30_000, retry: false };
const str = (value: unknown) => typeof value === "string" ? value : "";
export function sessionUser(user: Record<string, unknown>): User {
  const username = str(user["username"]);
  return {
    id: String(user["id"] ?? ""), username, name: str(user["fullName"]) || username,
    twoFactorEnabled: user["twoFactorEnabled"] === true,
    avatar: /^\/media\/[A-Za-z0-9_-]+\.(?:png|jpg|webp|gif)$/.test(str(user["avatar"])) ? str(user["avatar"]) : "",
    email: str(user["email"]), role: user["role"] === "administrator" ? "Administrador" : user["role"] === "editor" ? "Editor" : "Miembro",
    joined: str(user["createdAt"]), lastActive: str(user["lastActive"]),
    followers: 0, following: 0, publicProfile: false, feed: "nobody",
    visibility: { name: true, email: false, avatar: false, role: true, joined: false, lastActive: false, followers: false, activity: false },
  };
}
export function canEnterAdmin(user: Record<string, unknown>) {
  return hasAdminPermission(user, "admin.view");
}

export function hasAdminPermission(user: Record<string, unknown>, permission: string) {
  return user["isPrimaryAdmin"] === true || user["role"] === "administrator" ||
    (Array.isArray(user["permissions"]) && user["permissions"].includes(permission));
}
