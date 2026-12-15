import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { ApiError, CrossPointClient, type HttpFn } from "../src/api";
import { md5 } from "../src/md5";
import { DEFAULT_NOTE_TEMPLATE, DEFAULT_HIGHLIGHT_TEMPLATE, applyZone, bookTitle, renderFileName, renderNewNote, renderZone, BEGIN, END } from "../src/render";
import { runSync } from "../src/sync";
import { render } from "../src/template";
import type { Clipping, PluginData, Settings } from "../src/types";
import { normalizeServerUrl, resolveUrl } from "../src/url";

const settings: Settings = {
	serverUrl: "https://x.tld/crosspoint", username: "u", authKey: "k", folder: "F",
	groupByChapter: true, createOnlyIfClippings: true, filenameTemplate: "{{title}}",
	noteTemplate: DEFAULT_NOTE_TEMPLATE, highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE,
	syncOnStartup: false, autoSyncIntervalMin: 0, includeTimestamps: true, includeBlockIds: true,
};
const mkData = (): PluginData => ({ settings: { ...settings }, books: {}, lastSyncAt: null });

describe("md5", () => {
	it("matches node crypto", () => {
		for (const s of ["", "a", "abc", "message digest", "héllo wörld ✓", "x".repeat(55), "x".repeat(56), "x".repeat(64), "x".repeat(1000)])
			expect(md5(s)).toBe(createHash("md5").update(s).digest("hex"));
	});
});

describe("url", () => {
	it("normalises", () => {
		expect(normalizeServerUrl("  sync.mon-vps.tld/ ")).toBe("https://sync.mon-vps.tld");
		expect(normalizeServerUrl("http://192.168.1.10:8080//")).toBe("http://192.168.1.10:8080");
		expect(normalizeServerUrl("https://x.tld/crosspoint/")).toBe("https://x.tld/crosspoint");
		expect(normalizeServerUrl("")).toBe("");
		expect(resolveUrl("https://x.tld/cp", "/covers/a.jpg")).toBe("https://x.tld/cp/covers/a.jpg");
		expect(resolveUrl("https://x.tld", "https://cdn/a.jpg")).toBe("https://cdn/a.jpg");
	});
});

describe("template", () => {
	it("handles vars, sections, yaml filter", () => {
		expect(render("a {{x}} b", { x: "1" })).toBe("a 1 b");
		expect(render("{{#n}}N={{n}}{{/n}}{{^n}}none{{/n}}", { n: "" })).toBe("none");
		expect(render("{{#n}}N={{n}}{{/n}}", { n: "z" })).toBe("N=z");
		expect(render("t: {{t|yaml}}", { t: 'say "hi"\\' })).toBe('t: "say \\"hi\\"\\\\"');
	});
});

// ---- fake server ----
function fakeServer() {
	const docs: Record<string, { title: string | null; author: string | null; items: Clipping[] }> = {};
	let clock = 1000;
	const calls: string[] = [];
	const http: HttpFn = async ({ url, headers }) => {
		calls.push(url);
		if (headers["x-auth-key"] !== "k") return { status: 401, json: { code: 2001 }, headers: {} };
		const u = new URL(url);
		if (!u.pathname.startsWith("/crosspoint/api/v1/")) return { status: 404, json: null, headers: {} };
		if (u.pathname.endsWith("/progress")) {
			const ids = Object.keys(docs);
			const cur = Number(u.searchParams.get("cursor") ?? 0);
			const lim = Number(u.searchParams.get("limit") ?? 100);
			const slice = ids.slice(cur, cur + lim);
			return {
				status: 200, headers: {},
				json: {
					items: slice.map((d) => ({ document: d, title: docs[d]!.title, author: docs[d]!.author, cover_url: "/c/" + d })),
					next: cur + lim < ids.length ? String(cur + lim) : null,
				},
			};
		}
		const doc = decodeURIComponent(u.pathname.split("/").pop()!);
		const since = Number(u.searchParams.get("since") ?? 0);
		const limit = Math.min(Number(u.searchParams.get("limit") ?? 50), 100);
		const all = (docs[doc]?.items ?? []).filter((i) => i.updated_at! > since).sort((a, b) => a.updated_at! - b.updated_at!);
		const items = all.slice(0, limit);
		return { status: 200, headers: {}, json: { items, until: items.length ? items[items.length - 1]!.updated_at : since, more: all.length > limit } };
	};
	return {
		http, calls, docs,
		put(doc: string, c: Partial<Clipping> & { id: string; text: string }) {
			const d = (docs[doc] ??= { title: null, author: null, items: [] });
			const i = d.items.findIndex((x) => x.id === c.id);
			const item = { ...(i >= 0 ? d.items[i]! : {}), ...c, updated_at: ++clock } as Clipping;
			if (i >= 0) d.items[i] = item; else d.items.push(item);
		},
	};
}
const client = (http: HttpFn, sleep = async () => {}) =>
	new CrossPointClient({ serverUrl: "x.tld/crosspoint/", username: "u", authKey: "k", http, sleep });

describe("sync", () => {
	it("full + delta + tombstones + pagination", async () => {
		const srv = fakeServer();
		srv.docs["d1"] = { title: "Book One", author: "A", items: [] };
		for (let i = 0; i < 250; i++) srv.put("d1", { id: "c" + i, text: "t" + i, spine: 1, start_offset: i, chapter: "Ch" });
		srv.docs["d2"] = { title: null, author: null, items: [] };
		const data = mkData();
		const stats = await runSync({ client: client(srv.http), data, serverUrl: "https://x.tld/crosspoint" });
		expect(stats).toMatchObject({ books: 2, clippings: 250 });
		expect(Object.keys(data.books["d1"]!.clippings)).toHaveLength(250);
		expect(data.books["d1"]!.coverUrl).toBe("https://x.tld/crosspoint/c/d1");
		expect(srv.calls.filter((c) => c.includes("/clippings/d1")).length).toBe(3);

		// nothing new -> no dirty
		data.books["d1"]!.dirty = false; data.books["d2"]!.dirty = false;
		await runSync({ client: client(srv.http), data, serverUrl: "https://x.tld/crosspoint" });
		expect(data.books["d1"]!.dirty).toBe(false);

		// edit + delete
		srv.put("d1", { id: "c3", text: "t3", note: "hello" });
		srv.put("d1", { id: "c4", text: "t4", deleted: 1 });
		await runSync({ client: client(srv.http), data, serverUrl: "https://x.tld/crosspoint" });
		expect(data.books["d1"]!.dirty).toBe(true);
		expect(data.books["d1"]!.clippings["c3"]!.note).toBe("hello");
		expect(data.books["d1"]!.clippings["c4"]).toBeUndefined();
		expect(Object.keys(data.books["d1"]!.clippings)).toHaveLength(249);

		// force resync keeps cache, same result
		await runSync({ client: client(srv.http), data, serverUrl: "https://x.tld/crosspoint", force: true });
		expect(Object.keys(data.books["d1"]!.clippings)).toHaveLength(249);
	});

	it("errors: 401, 404, network, 429 backoff", async () => {
		const bad = new CrossPointClient({ serverUrl: "https://x.tld/crosspoint", username: "u", authKey: "no", http: fakeServer().http });
		await expect(bad.listProgressPage()).rejects.toMatchObject({ kind: "auth" });
		const wrong = new CrossPointClient({ serverUrl: "https://x.tld/other", username: "u", authKey: "k", http: fakeServer().http });
		await expect(wrong.listProgressPage()).rejects.toMatchObject({ kind: "notfound" });
		const down = client(async () => { throw new Error("ENOTFOUND"); });
		await expect(down.listProgressPage()).rejects.toMatchObject({ kind: "network" });
		let n = 0; const waits: number[] = [];
		const flaky = client(async () => (++n < 3 ? { status: 429, json: null, headers: {} } : { status: 200, json: { items: [], next: null }, headers: {} }), async (ms) => { waits.push(ms); });
		await flaky.listProgressPage();
		expect(waits).toEqual([1000, 2000]);
		expect(new ApiError("x", "network")).toBeInstanceOf(Error);
	});
});

describe("render", () => {
	const book = () => {
		const mk = (id: string, o: Partial<Clipping>): Clipping => ({ id, text: "t-" + id, created_at: 1752300000, ...o });
		return {
			title: "My: Book?", author: 'Au "thor"', filename: null, coverUrl: null, since: 0, notePath: null, lastName: null, dirty: true,
			clippings: {
				b: mk("b", { spine: 2, chapter: "Two", start_offset: 5 }),
				a: mk("a", { spine: 1, chapter: "One", start_offset: 9, note: "my note", text: "line1\nline2" }),
				c: mk("c", { spine: 1, chapter: "One", start_offset: 2 }),
			},
		};
	};
	it("zone: order, chapters, quoting, block ids, idempotent", () => {
		const z = renderZone(book(), settings);
		expect(z).toBe(renderZone(book(), settings));
		expect(z.startsWith(BEGIN) && z.endsWith(END)).toBe(true);
		expect(z.indexOf("t-c")).toBeLessThan(z.indexOf("line1"));
		expect(z.indexOf("line1")).toBeLessThan(z.indexOf("t-b"));
		expect(z.match(/^## One$/gm)).toHaveLength(1);
		expect(z).toContain("> line1\n> line2");
		expect(z).toContain("**Note :** my note");
		expect(z).toContain("^cp-a");
		expect(z).not.toMatch(/\n{3,}/);
		expect(renderZone(book(), { ...settings, groupByChapter: false })).not.toContain("## ");
		expect(z).not.toContain("<!--");
		expect(z).toMatch(/\d{2}:\d{2}<\/small>/);
		const lean = renderZone(book(), { ...settings, includeBlockIds: false, includeTimestamps: false });
		expect(lean).not.toContain("^cp-");
		expect(lean).not.toContain("<small>");
		expect(lean).toContain("> t-c\n\n> line1");
	});
	it("new note + front-matter is valid and user text preserved", () => {
		const note = renderNewNote("doc123", book(), settings, "2026-01-01T00:00:00.000Z");
		expect(note).toContain('title: "My: Book?"');
		expect(note).toContain('author: "Au \\"thor\\""');
		expect(note).toContain('crosspoint_document: "doc123"');
		expect(note.match(new RegExp(BEGIN.replace(/[%]/g, "\\%"), "g"))).toHaveLength(1);
		const edited = "my intro\n" + note + "\nmy outro";
		const b = book(); delete b.clippings["a"];
		const out = applyZone(edited, renderZone(b, settings));
		expect(out.startsWith("my intro\n---")).toBe(true);
		expect(out.endsWith("\nmy outro")).toBe(true);
		expect(out).not.toContain("line1");
		expect(applyZone(out, renderZone(b, settings))).toBe(out);
		// manual note without markers -> appended
		expect(applyZone("hand written", renderZone(b, settings))).toMatch(/^hand written\n\n%% BEGIN/);
	});
	it("names", () => {
		expect(renderFileName("d", book(), settings)).toBe("My Book");
		expect(bookTitle({ title: null, filename: "Foo - Bar.epub" }, "abcdef123")).toBe("Foo - Bar");
		expect(bookTitle({ title: null, filename: null }, "abcdef123")).toBe("Sans titre (abcdef)");
	});
});
