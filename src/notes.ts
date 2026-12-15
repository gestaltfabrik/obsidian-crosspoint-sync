import { App, TFile, normalizePath } from "obsidian";
import { applyZone, renderFileName, renderNewNote, renderZone, noteCtx, shortDoc } from "./render";
import type { PluginData } from "./types";

/** Writes dirty books to the vault. Returns the number of notes created/modified. */
export async function writeNotes(app: App, data: PluginData): Promise<number> {
	const s = data.settings;
	const iso = new Date().toISOString();
	let written = 0;

	// Index existing notes by crosspoint_document (front-matter).
	const byDoc = new Map<string, TFile>();
	for (const f of app.vault.getMarkdownFiles()) {
		const d = app.metadataCache.getFileCache(f)?.frontmatter?.["crosspoint_document"] as unknown;
		if (typeof d === "string" && !byDoc.has(d)) byDoc.set(d, f);
	}

	for (const [doc, b] of Object.entries(data.books)) {
		if (!b.dirty) continue;
		const count = Object.keys(b.clippings).length;
		let file: TFile | null = byDoc.get(doc) ?? null;
		if (!file && b.notePath) {
			// Fallback when the metadata cache is not ready: trust notePath unless it belongs to another book.
			const f = app.vault.getFileByPath(b.notePath);
			const d = f ? (app.metadataCache.getFileCache(f)?.frontmatter?.["crosspoint_document"] as unknown) : undefined;
			if (f && (d === undefined || d === doc)) file = f;
		}
		if (!file && count === 0 && s.createOnlyIfClippings) { b.dirty = false; continue; }

		const name = renderFileName(doc, b, s);
		const zone = renderZone(b, s);

		if (!file) {
			const folder = normalizePath(s.folder || "/");
			if (folder !== "/" && !app.vault.getFolderByPath(folder)) await app.vault.createFolder(folder);
			let path = normalizePath(`${folder}/${name}.md`);
			if (app.vault.getAbstractFileByPath(path)) path = normalizePath(`${folder}/${name} (${shortDoc(doc)}).md`);
			file = await app.vault.create(path, renderNewNote(doc, b, s, iso));
			byDoc.set(doc, file);
			written++;
		} else {
			// Rename only when the server-side title (rendered name) changed since the last sync.
			if (b.lastName !== null && b.lastName !== name && file.basename !== name) {
				const dir = file.parent && file.parent.path !== "/" ? file.parent.path : "";
				let path = normalizePath(`${dir}/${name}.md`);
				if (app.vault.getAbstractFileByPath(path)) path = normalizePath(`${dir}/${name} (${shortDoc(doc)}).md`);
				if (!app.vault.getAbstractFileByPath(path)) {
					await app.fileManager.renameFile(file, path);
					file = app.vault.getFileByPath(path) ?? file;
				}
			}
			let changed = false;
			await app.vault.process(file, (cur) => {
				const next = applyZone(cur, zone);
				changed = next !== cur;
				return next;
			});
			const ctx = noteCtx(doc, b, iso);
			const cur = (app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
			const metaDiffers =
				cur["title"] !== ctx["title"] || (cur["author"] ?? "") !== ctx["author"] ||
				(cur["cover"] ?? "") !== ctx["coverUrl"] || cur["crosspoint_document"] !== doc;
			if (changed) written++;
			if (changed || metaDiffers) {
				await app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
					fm["title"] = ctx["title"];
					fm["author"] = ctx["author"];
					fm["cover"] = ctx["coverUrl"];
					fm["crosspoint_document"] = doc;
					if (changed) fm["last_synced"] = iso;
				});
			}
		}
		b.notePath = file.path;
		b.lastName = name;
		b.dirty = false;
	}
	return written;
}
