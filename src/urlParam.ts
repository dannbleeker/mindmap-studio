/** Take a setting that a shared link put in the address out of it, once it was changed here: it would win
 *  over the new choice on every reload. */
export function dropUrlParam(name: string): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(name)) return;
    url.searchParams.delete(name);
    window.history.replaceState(null, "", url);
  } catch {
    // best-effort
  }
}
