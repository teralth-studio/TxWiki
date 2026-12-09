export function authReturnPath(value: string | null, origin: string): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f\u007f]/.test(value)) {
    return "/";
  }

  try {
    const target = new URL(value, origin);
    if (target.origin !== new URL(origin).origin || /^\/(?:api|auth|wiki-assets)(?:\/|$)/.test(target.pathname)) {
      return "/";
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return "/";
  }
}
