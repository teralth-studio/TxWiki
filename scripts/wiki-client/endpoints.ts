import { api, type RequestOptions } from "./api";

export function startOAuth<T>(provider: string, options?: RequestOptions) {
  return api<T>(`/api/auth/oauth/${encodeURIComponent(provider)}/start`, { ...options, method: "POST" });
}

export function signInWithPassword<T>(options?: RequestOptions) {
  return api<T>("/api/auth/login", { ...options, method: "POST" });
}

export function registerAccount<T>(options?: RequestOptions) {
  return api<T>("/api/auth/register", { ...options, method: "POST" });
}

export function confirmEmail<T>(emailChange: boolean, options?: RequestOptions) {
  return api<T>(emailChange ? "/api/profile/email/confirm" : "/api/auth/verify", { ...options, method: "POST" });
}

export function resendVerification<T>(options?: RequestOptions) {
  return api<T>("/api/auth/resend-verification", { ...options, method: "POST" });
}

export function readResetAccount<T>(options?: RequestOptions) {
  return api<T>("/api/auth/reset-account", { ...options, method: "POST" });
}

export function resetPassword<T>(options?: RequestOptions) {
  return api<T>("/api/auth/reset", { ...options, method: "POST" });
}

export function requestPasswordReset<T>(options?: RequestOptions) {
  return api<T>("/api/auth/forgot", { ...options, method: "POST" });
}

export function changePassword<T>(options?: RequestOptions) {
  return api<T>("/api/auth/password", { ...options, method: "POST" });
}

export function verifySecondFactor<T>(options?: RequestOptions) {
  return api<T>("/api/auth/two-factor/verify", { ...options, method: "POST" });
}

export function uploadBiographyImage<T>(options?: RequestOptions) {
  return api<T>("/api/profile/public/images", { ...options, method: "POST" });
}

export function searchWiki<T>(params: URLSearchParams, options?: RequestOptions) {
  return api<T>(`/api/search?${params}`, options);
}

export function reactToPage<T>(id: number, options?: RequestOptions) {
  return api<T>(`/api/pages/${id}/reactions`, { ...options, method: "POST" });
}

export function readAccount<T>(options?: RequestOptions) {
  return api<T>("/api/profile", options);
}

export function confirmProfileEmail<T>(options?: RequestOptions) {
  return api<T>("/api/profile/email/confirm", { ...options, method: "POST" });
}

export function saveAccount<T>(options?: RequestOptions) {
  return api<T>("/api/profile", { ...options, method: "PUT" });
}

export function updateAvatar<T>(options?: RequestOptions) {
  return api<T>("/api/profile/avatar", options);
}

export function requestEmailChange<T>(options?: RequestOptions) {
  return api<T>("/api/profile/email", { ...options, method: "POST" });
}

export function readPublicSettings<T>(options?: RequestOptions) {
  return api<T>("/api/profile/public", options);
}

export function savePublicSettings<T>(options?: RequestOptions) {
  return api<T>("/api/profile/public", { ...options, method: "PUT" });
}

export function updateBanner<T>(options?: RequestOptions) {
  return api<T>("/api/profile/public/banner", options);
}

export function saveNotifications<T>(options?: RequestOptions) {
  return api<T>("/api/profile/notifications", { ...options, method: "PUT" });
}

export function linkProvider<T>(provider: string, options?: RequestOptions) {
  return api<T>(`/api/profile/connections/${encodeURIComponent(provider)}/start`, { ...options, method: "POST" });
}

export function unlinkProvider<T>(provider: string, options?: RequestOptions) {
  return api<T>(`/api/profile/connections/${encodeURIComponent(provider)}`, { ...options, method: "DELETE" });
}

export function listPasskeys<T>(options?: RequestOptions) {
  return api<T>("/api/profile/passkeys", options);
}

export function setupSecondFactor<T>(options?: RequestOptions) {
  return api<T>("/api/auth/two-factor/setup", { ...options, method: "POST" });
}

export function activateSecondFactor<T>(options?: RequestOptions) {
  return api<T>("/api/auth/two-factor/activate", { ...options, method: "POST" });
}

export function disableSecondFactor<T>(options?: RequestOptions) {
  return api<T>("/api/auth/two-factor/disable", { ...options, method: "POST" });
}

export function regenerateRecoveryCodes<T>(options?: RequestOptions) {
  return api<T>("/api/auth/two-factor/recovery", { ...options, method: "POST" });
}

export function deletePasskey<T>(id: string, options?: RequestOptions) {
  return api<T>("/api/profile/passkeys/" + encodeURIComponent(id), { ...options, method: "DELETE" });
}

export function readPublicProfile<T>(id: string, options?: RequestOptions) {
  return api<T>("/api/users/" + encodeURIComponent(id), options);
}

export function setFollowing<T>(id: string, options?: RequestOptions) {
  return api<T>(`/api/users/${encodeURIComponent(id)}/follow`, options);
}

export function readProfilePage<T>(id: string, section: string, page: number, options?: RequestOptions) {
  return api<T>(`/api/users/${encodeURIComponent(id)}/${section}?page=${page + 1}`, options);
}

export function publishFeedMessage<T>(id: string, options?: RequestOptions) {
  return api<T>(`/api/users/${encodeURIComponent(id)}/feed`, { ...options, method: "POST" });
}

export function deleteFeedMessage<T>(id: string, message: string, options?: RequestOptions) {
  return api<T>(`/api/users/${encodeURIComponent(id)}/feed/${encodeURIComponent(message)}`, { ...options, method: "DELETE" });
}

export function renderPlantUml<T>(options?: RequestOptions) {
  return api<T>("/api/diagram/plantuml", { ...options, method: "POST" });
}

export function readPageEmbed<T>(id: string, lang: string, options?: RequestOptions) {
  return api<T>("/api/page-embed/" + id + "?" + new URLSearchParams({ lang }), options);
}

export function readConfig<T>(options?: RequestOptions) {
  return api<T>("/api/config", options);
}

export function listProviders<T>(options?: RequestOptions) {
  return api<T>("/api/auth/connections", options);
}

export function readWiki<T>(navigation: boolean, slug: string | null | undefined, options?: RequestOptions) {
  return api<T>(navigation
      ? "/api/navigation/" + encodeURIComponent(slug || "")
      : "/api/pages?view=page" + (slug ? "&slug=" + encodeURIComponent(slug) : ""), options);
}

export function readWikiNavigation<T>(options?: RequestOptions) {
  return api<T>("/api/pages?view=navigation", options);
}

export function signOut<T>(options?: RequestOptions) {
  return api<T>("/api/auth/logout", { ...options, method: "POST" });
}

export function unlockSite(password: string) {
  return api("/api/site-access", { method: "POST", body: { password } });
}

export function readUpdateProgress<T>(options?: RequestOptions) {
  return api<T>("/api/updates/progress", options);
}

export async function readLanguage(lang: string, signal: AbortSignal) {
  const response = await fetch("/languages/language_" + encodeURIComponent(lang) + ".json", {
    signal, credentials: "same-origin", redirect: "error", headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Could not load the language file.");
  const dictionary: unknown = await response.json();
  if (!dictionary || typeof dictionary !== "object" || Array.isArray(dictionary)) return {};
  return dictionary as Record<string, unknown>;
}
