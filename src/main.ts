import { Notice, Plugin, requestUrl } from "obsidian";
import { ApiError, CrossPointClient, type HttpFn } from "./api";
import { writeNotes } from "./notes";
import { DEFAULT_SETTINGS, CrossPointSettingTab } from "./settings";
import { LEGACY_HIGHLIGHT_TEMPLATES } from "./render";
import { runSync } from "./sync";
import type { PluginData } from "./types";
import { normalizeServerUrl } from "./url";

const http: HttpFn = async ({ url, headers }) => {
	const r = await requestUrl({ url, headers, method: "GET", throw: false });
	let json: unknown = null;
	try {
		json = r.json;
	} catch {
		json = null;
	}
	const h: Record<string, string> = {};
	for (const [k, v] of Object.entries(r.headers ?? {})) h[k.toLowerCase()] = v;
	return { status: r.status, json, headers: h };
};

export default class CrossPointPlugin extends Plugin {
	data!: PluginData;
	private syncing = false;
	private intervalId: number | null = null;

	async onload() {
		await this.loadData_();
		this.addSettingTab(new CrossPointSettingTab(this.app, this));
		this.addRibbonIcon("book-open", "Sync clippings", () => void this.sync(false));
		this.addCommand({ id: "sync", name: "Sync clippings", callback: () => void this.sync(false) });
		this.addCommand({ id: "resync-all", name: "Resync everything (ignore cursors)", callback: () => void this.sync(true) });
		this.scheduleAutoSync();
		if (this.data.settings.syncOnStartup) {
			this.app.workspace.onLayoutReady(() => void this.sync(false, true));
		}
	}

	async loadData_() {
		const raw = ((await this.loadData()) ?? {}) as Partial<PluginData>;
		this.data = {
			settings: Object.assign({}, DEFAULT_SETTINGS, raw.settings),
			books: raw.books ?? {},
			lastSyncAt: raw.lastSyncAt ?? null,
		};
		if (LEGACY_HIGHLIGHT_TEMPLATES.includes(this.data.settings.highlightTemplate)) {
			this.data.settings.highlightTemplate = DEFAULT_SETTINGS.highlightTemplate;
			for (const b of Object.values(this.data.books)) b.dirty = true;
			await this.saveData_();
		}
	}

	async saveData_() {
		await this.saveData(this.data);
	}

	async markAllDirty() {
		for (const b of Object.values(this.data.books)) b.dirty = true;
		await this.saveData_();
	}

	scheduleAutoSync() {
		if (this.intervalId !== null) {
			window.clearInterval(this.intervalId);
			this.intervalId = null;
		}
		const min = this.data.settings.autoSyncIntervalMin;
		if (min > 0) {
			this.intervalId = window.setInterval(() => void this.sync(false, true), min * 60_000);
			this.registerInterval(this.intervalId);
		}
	}

	private client(): CrossPointClient | null {
		const s = this.data.settings;
		if (!normalizeServerUrl(s.serverUrl) || !s.username || !s.authKey) return null;
		return new CrossPointClient({ serverUrl: s.serverUrl, username: s.username, authKey: s.authKey, http });
	}

	async testConnection(): Promise<string> {
		const c = this.client();
		if (!c) return "Configure l'URL du serveur et tes identifiants dans les réglages.";
		try {
			await c.listProgressPage(undefined, 1);
			return "Connexion OK ✔";
		} catch (e) {
			return e instanceof Error ? e.message : String(e);
		}
	}

	async sync(force: boolean, silent = false) {
		const c = this.client();
		if (!c) {
			if (!silent) new Notice("Configure l'URL du serveur et tes identifiants dans les réglages.");
			return;
		}
		if (this.syncing) {
			if (!silent) new Notice("Une synchronisation est déjà en cours.");
			return;
		}
		this.syncing = true;
		try {
			if (!silent) new Notice("Synchronisation en cours…");
			const stats = await runSync({
				client: c,
				data: this.data,
				serverUrl: normalizeServerUrl(this.data.settings.serverUrl),
				force,
			});
			const written = await writeNotes(this.app, this.data);
			this.data.lastSyncAt = Math.floor(Date.now() / 1000);
			if (!silent || written > 0) {
				new Notice(`CrossPoint : ${stats.clippings} clippings dans ${stats.books} livres (${written} note(s) mise(s) à jour).`);
			}
		} catch (e) {
			const msg = e instanceof ApiError || e instanceof Error ? e.message : String(e);
			new Notice(`CrossPoint : échec — ${msg}`, 8000);
			console.error("[crosspoint]", e);
		} finally {
			this.syncing = false;
			await this.saveData_();
		}
	}
}
