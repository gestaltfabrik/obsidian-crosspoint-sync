import { describe, expect, it } from "vitest";
import { writeNotes } from "../src/notes";
import { DEFAULT_HIGHLIGHT_TEMPLATE, DEFAULT_NOTE_TEMPLATE } from "../src/render";
import type { PluginData } from "../src/types";

// Minimal in-memory vault implementing only what notes.ts uses.
function fakeApp() {
	const files = new Map<string, string>();
	const folders = new Set<string>();
	let writes = 0;
	const mk = (path: string) => {
		const i = path.lastIndexOf("/");
		return { path, basename: path.slice(i + 1).replace(/\.md$/, ""), parent: { path: i < 0 ? "/" : path.slice(0, i) } };
	};
	const fmOf = (c: string) => {
		const m = /^---\n([\s\S]*?)\n---/.exec(c);
		if (!m) return undefined;
		const o: Record<string, unknown> = {};
		for (const l of m[1]!.split("\n")) { const k = /^(\w+):\s*(.*)$/.exec(l); if (k) { try { o[k[1]!] = JSON.parse(k[2]!); } catch { o[k[1]!] = k[2]; } } }
		return o;
	};
	const app: any = {
		vault: {
			getMarkdownFiles: () => [...files.keys()].map(mk),
			getFileByPath: (p: string) => (files.has(p) ? mk(p) : null),
			getFolderByPath: (p: string) => (folders.has(p) ? {} : null),
			createFolder: async (p: string) => void folders.add(p),
			getAbstractFileByPath: (p: string) => (files.has(p) ? mk(p) : null),
			create: async (p: string, c: string) => { files.set(p, c); writes++; return mk(p); },
			process: async (f: { path: string }, fn: (c: string) => string) => {
				const cur = files.get(f.path)!; const next = fn(cur);
				if (next !== cur) { files.set(f.path, next); writes++; }
			},
		},
		metadataCache: { getFileCache: (f: { path: string }) => ({ frontmatter: fmOf(files.get(f.path) ?? "") }) },
		fileManager: {
			renameFile: async (f: { path: string }, np: string) => { files.set(np, files.get(f.path)!); files.delete(f.path); writes++; },
			processFrontMatter: async (f: { path: string }, fn: (fm: Record<string, unknown>) => void) => {
				const c = files.get(f.path)!; const fm = fmOf(c)!; fn(fm);
				const body = c.replace(/^---\n[\s\S]*?\n---/, "");
				files.set(f.path, "---\n" + Object.entries(fm).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n") + "\n---" + body);
				writes++;
			},
		},
	};
	return { app, files, writes: () => writes };
}

const data = (): PluginData => ({
	settings: {
		serverUrl: "https://x", username: "u", authKey: "k", folder: "CrossPoint Clippings", groupByChapter: true,
		createOnlyIfClippings: true, filenameTemplate: "{{title}}", noteTemplate: DEFAULT_NOTE_TEMPLATE,
		highlightTemplate: DEFAULT_HIGHLIGHT_TEMPLATE, syncOnStartup: false, autoSyncIntervalMin: 0, includeTimestamps: true, includeBlockIds: true,
	},
	lastSyncAt: null,
	books: {
		d1: { title: "Foundryside", author: "RJB", filename: null, coverUrl: null, since: 5, notePath: null, lastName: null, dirty: true,
			clippings: { a: { id: "a", text: "hello", chapter: "C1", spine: 1, created_at: 1752300000 } } },
		d2: { title: "Empty", author: null, filename: null, coverUrl: null, since: 0, notePath: null, lastName: null, dirty: true, clippings: {} },
	},
});

describe("writeNotes", () => {
	it("creates, is idempotent, preserves user text, renames on server title change, handles collisions", async () => {
		const { app, files, writes } = fakeApp();
		const d = data();
		expect(await writeNotes(app, d)).toBe(1);
		expect([...files.keys()]).toEqual(["CrossPoint Clippings/Foundryside.md"]); // d2 skipped (no clippings)
		const path = "CrossPoint Clippings/Foundryside.md";
		expect(files.get(path)).toContain("^cp-a");
		expect(d.books["d1"]!.dirty).toBe(false);

		// second pass with everything dirty but unchanged -> zero writes
		for (const b of Object.values(d.books)) b.dirty = true;
		const w0 = writes();
		expect(await writeNotes(app, d)).toBe(0);
		expect(writes()).toBe(w0);

		// user edits outside zone, new clipping arrives
		files.set(path, files.get(path)!.replace("# Foundryside", "# Foundryside\nINTRO") + "\nOUTRO");
		d.books["d1"]!.clippings["b"] = { id: "b", text: "second", chapter: "C1", spine: 1, start_offset: 50, created_at: 1752300001 };
		d.books["d1"]!.dirty = true;
		expect(await writeNotes(app, d)).toBe(1);
		const c = files.get(path)!;
		expect(c).toContain("# Foundryside\nINTRO");
		expect(c.endsWith("\nOUTRO")).toBe(true);
		expect(c).toContain("^cp-b");

		// title arrives/changes on server -> rename, same doc id, front-matter updated
		d.books["d1"]!.title = "Foundryside (2nd)"; d.books["d1"]!.dirty = true;
		await writeNotes(app, d);
		expect(files.has(path)).toBe(false);
		const np = "CrossPoint Clippings/Foundryside (2nd).md";
		expect(files.get(np)).toContain('title: "Foundryside (2nd)"');
		expect(files.get(np)).toContain('crosspoint_document: "d1"');
		expect(d.books["d1"]!.notePath).toBe(np);

		// collision: other book with same title
		d.books["d3"] = { ...d.books["d1"]!, title: "Foundryside (2nd)", notePath: null, lastName: null, dirty: true, clippings: { z: { id: "z", text: "zz" } } };
		await writeNotes(app, d);
		expect(files.size).toBe(2);
		expect([...files.keys()].some((k) => /Foundryside \(2nd\) \(d3\)\.md$/.test(k))).toBe(true);
	});
});
