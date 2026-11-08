/**
 * Where to go after signing in. Parsing with the URL class is what makes this safe:
 * browsers strip tabs and newlines and treat backslashes as slashes, so string checks
 * can be fooled by values like "/\t/evil.example" into leaving the site.
 */
export function safeNextPath(next: string | null | undefined, origin: string): string {
  if (!next) return "/";
  try {
    const url = new URL(next, origin);
    if (url.origin !== origin) return "/";
    if (/^\/(login|register|forgot)(\/|$)/.test(url.pathname)) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
