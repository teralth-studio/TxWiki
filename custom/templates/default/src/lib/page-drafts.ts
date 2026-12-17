const prefix = "txwiki:draft:";
const lifetime = 24 * 60 * 60 * 1000;
const maxLength = 1_000_000;
let writesEnabled = true;

export function draftKey(user: string, space: string, route: string, lang: string) {
  return `${prefix}wiki-toolbar:${user}:${space}:${route}:${lang}`;
}

export function readDraft(key: string) {
  try {
    const raw = sessionStorage.getItem(key) ?? localStorage.getItem(key);
    if (!raw || raw.length > maxLength) return undefined;
    const draft = JSON.parse(raw) as { html?: unknown; at?: unknown } | null;
    if (typeof draft?.html === "string" && typeof draft.at === "number" &&
        draft.at <= Date.now() && draft.at > Date.now() - lifetime) return draft.html;
    removeDraft(key);
  } catch {}
  return undefined;
}

export function writeDraft(key: string, html: string) {
  if (!writesEnabled) return;
  try {
    const draft = JSON.stringify({ html, at: Date.now() });
    if (draft.length <= maxLength) sessionStorage.setItem(key, draft);
    else sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch {}
}

export function removeDraft(key: string) {
  try { sessionStorage.removeItem(key); localStorage.removeItem(key); } catch {}
}

export function clearDrafts() {
  writesEnabled = false;
  try {
    for (const storage of [sessionStorage, localStorage]) {
      for (const key of Object.keys(storage)) if (key.startsWith(prefix)) storage.removeItem(key);
    }
  } catch {}
}
