import type { Clipping, DeltaPage, ProgressItem, ProgressPage } from "./types";
import { normalizeServerUrl } from "./url";

export interface HttpResponse {
	status: number;
	json: unknown;
	headers: Record<string, string>;
}
/** Injected transport (Obsidian's requestUrl in production, a fake in tests). Must not throw on HTTP errors. */
export type HttpFn = (req: { url: string; headers: Record<string, string> }) => Promise<HttpResponse>;

export class ApiError extends Error {
	constructor(
		message: string,
		public kind: "network" | "auth" | "notfound" | "ratelimit" | "server" | "protocol",
		public status = 0,
	) {
		super(message);
	}
}

export interface ClientOptions {
	serverUrl: string;
	username: string;
	authKey: string;
	http: HttpFn;
	sleep?: (ms: number) => Promise<void>;
	maxRetries?: number;
}

export class CrossPointClient {
	private base: string;
	private sleep: (ms: number) => Promise<void>;
	private maxRetries: number;

	constructor(private o: ClientOptions) {
		this.base = normalizeServerUrl(o.serverUrl);
		this.sleep = o.sleep ?? ((ms) => new Promise((r) => window.setTimeout(r, ms)));
		this.maxRetries = o.maxRetries ?? 4;
	}

	private async get(path: string, query: Record<string, string | number | undefined>): Promise<unknown> {
		const qs = Object.entries(query)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
			.join("&");
		const url = `${this.base}${path}${qs ? "?" + qs : ""}`;
		const headers = { "x-auth-user": this.o.username, "x-auth-key": this.o.authKey };
		for (let attempt = 0; ; attempt++) {
			let res: HttpResponse;
			try {
				res = await this.o.http({ url, headers });
			} catch (e) {
				throw new ApiError(
					`Serveur injoignable (${e instanceof Error ? e.message : String(e)}) — vérifie l'URL et ta connexion.`,
					"network",
				);
			}
			if (res.status === 429) {
				if (attempt >= this.maxRetries)
					throw new ApiError("Trop de requêtes (429) : le serveur limite le débit, réessaie plus tard.", "ratelimit", 429);
				const ra = Number(res.headers["retry-after"]);
				await this.sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt);
				continue;
			}
			if (res.status === 401) throw new ApiError("Identifiants refusés (401) — vérifie le nom d'utilisateur et la clé.", "auth", 401);
			if (res.status === 404)
				throw new ApiError(
					"Ce serveur ne répond pas sur /api/v1 — vérifie l'URL et que c'est bien une instance crosspoint-sync.",
					"notfound",
					404,
				);
			if (res.status >= 400) {
				const msg = (res.json as { message?: string } | null)?.message ?? "";
				throw new ApiError(`Erreur serveur ${res.status}${msg ? " : " + msg : ""}`, "server", res.status);
			}
			return res.json;
		}
	}

	async listProgressPage(cursor?: string, limit = 100): Promise<ProgressPage> {
		const j = await this.get("/api/v1/progress", { limit, cursor });
		const items = Array.isArray(j) ? j : (j as { items?: unknown })?.items;
		if (!Array.isArray(items)) throw new ApiError("Réponse /progress inattendue.", "protocol");
		const next = Array.isArray(j) ? null : ((j as { next?: unknown }).next ?? null);
		return { items: items as ProgressItem[], next: typeof next === "string" ? next : typeof next === "number" ? String(next) : null };
	}

	async *listProgress(): AsyncGenerator<ProgressItem> {
		let cursor: string | undefined;
		do {
			const p = await this.listProgressPage(cursor, 500);
			for (const it of p.items) if (it && typeof it.document === "string") yield it;
			cursor = p.next ?? undefined;
		} while (cursor);
	}

	async getClippingsDelta(doc: string, since: number, limit = 100): Promise<DeltaPage> {
		const j = (await this.get(`/api/v1/clippings/${encodeURIComponent(doc)}`, { since, limit })) as {
			items?: unknown;
			until?: unknown;
			more?: unknown;
		} | null;
		if (!j || !Array.isArray(j.items)) throw new ApiError("Réponse /clippings inattendue.", "protocol");
		return {
			items: j.items as Clipping[],
			until: typeof j.until === "number" ? j.until : null,
			more: j.more === true,
		};
	}
}
