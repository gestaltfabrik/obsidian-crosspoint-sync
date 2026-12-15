/** Normalise a user-typed server URL. Returns "" when empty. Keeps sub-paths. */
export function normalizeServerUrl(raw: string): string {
	let u = raw.trim();
	if (!u) return "";
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = "https://" + u;
	return u.replace(/\/+$/, "");
}

export function resolveUrl(serverUrl: string, maybeRelative: string | null | undefined): string | null {
	if (!maybeRelative) return null;
	if (/^[a-z][a-z0-9+.-]*:/i.test(maybeRelative)) return maybeRelative;
	return serverUrl + (maybeRelative.startsWith("/") ? "" : "/") + maybeRelative;
}
