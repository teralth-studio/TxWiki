import { api, type SessionResponse } from "./api";

export async function authenticatePasskey(rememberMe: boolean, captchaToken: string) {
  if (!window.PublicKeyCredential?.parseRequestOptionsFromJSON) throw new Error("Las llaves de acceso no están disponibles.");
  const options = await api<PublicKeyCredentialRequestOptionsJSON>("/api/auth/passkeys/options", { method: "POST", body: { rememberMe, captchaToken } });
  const credential = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("No se pudo usar la llave de acceso.");
  return api<SessionResponse>("/api/auth/passkeys/verify", { method: "POST", body: { response: credential.toJSON() } });
}
export async function registerPasskey(currentPassword: string, name: string) {
  if (!canRegisterPasskey()) throw new Error("Las llaves de acceso no están disponibles.");
  const options = await api<PublicKeyCredentialCreationOptionsJSON>("/api/profile/passkeys/register/options", { method: "POST", body: { password: currentPassword } });
  const credential = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) });
  if (!(credential instanceof PublicKeyCredential)) throw new Error("No se pudo usar la llave de acceso.");
  await api("/api/profile/passkeys/register/verify", { method: "POST", body: { response: credential.toJSON(), name } });
}

export function canRegisterPasskey() {
  return typeof window !== "undefined" && window.isSecureContext &&
    typeof window.PublicKeyCredential?.parseCreationOptionsFromJSON === "function" &&
    typeof navigator.credentials?.create === "function";
}
