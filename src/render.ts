import { render, type Ctx } from "./template";
import type { BookState, Clipping, Settings } from "./types";

export const BEGIN = "%% BEGIN CROSSPOINT CLIPPINGS %%";
export const END = "%% END CROSSPOINT CLIPPINGS %%";

export const DEFAULT_NOTE_TEMPLATE = `---
title: {{title|yaml}}
author: {{author|yaml}}
crosspoint_document: {{document|yaml}}
tags: [clippings, crosspoint]
cover: {{coverUrl|yaml}}
last_synced: {{lastSyncISO|yaml}}
---

# {{title}}
{{#author}}*{{author}}*{{/author}}

{{{clippings}}}
`;

/** Previous default, migrated automatically on load. */
export const LEGACY_HIGHLIGHT_TEMPLATES = [
	`> {{text}} ^cp-{{id}}
{{#note}}

**Note :** {{note}}
{{/note}}
{{#timestamps}}

<small>{{createdDate}}</small>
{{/timestamps}}`,
];

export const DEFAULT_HIGHLIGHT_TEMPLATE = `> {{text}}{{#blockId}} {{blockId}}{{/blockId}}
{{#note}}

**Note :** {{note}}
{{/note}}
{{#timestamps}}

<small>{{createdDate}} {{createdTime}}</small>
{{/timestamps}}`;

export function shortDoc(doc: string): string {
	return doc.slice(0, 6);
}

export function bookTitle(b: Pick<BookState, "title" | "filename">, doc: string): string {
	if (b.title && b.title.trim()) return b.title.trim();
	if (b.filename && b.filename.trim()) return b.filename.trim().replace(/\.[^./\\]{1,8}$/, "");
	return `Sans titre (${shortDoc(doc)})`;
}

export function sanitizeFilename(name: string): string {
	const s = name.replace(/[\\/:*?"<>|]/g, "").replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).trim();
	return s.replace(/^\.+/, "") || "Sans titre";
}

function cmpNum(a: number | null | undefined, b: number | null | undefined): number | null {
	if (a == null || b == null) return null;
	return a - b;
}

export function compareClippings(a: Clipping, b: Clipping): number {
	return (
		(a.spine ?? 0) - (b.spine ?? 0) ||
		cmpNum(a.start_offset, b.start_offset) ||
		cmpNum(a.start_word, b.start_word) ||
		(a.created_at ?? 0) - (b.created_at ?? 0) ||
		(a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}

function pad(n: number): string { return String(n).padStart(2, "0"); }
function ymd(ts: number): string {
	const d = new Date(ts * 1000);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function hm(ts: number): string {
	const d = new Date(ts * 1000);
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function quote(text: string): string {
	return text.replace(/\r\n?/g, "\n").trim().split("\n").join("\n> ");
}

export function clippingCtx(c: Clipping, s: Pick<Settings, "includeTimestamps" | "includeBlockIds">): Ctx {
	const ts = c.created_at ?? 0;
	return {
		text: quote(c.text ?? ""),
		note: (c.note ?? "").trim(),
		chapter: c.chapter ?? "",
		color: c.color ?? "",
		id: c.id,
		spine: c.spine ?? "",
		page: c.start_page ?? "",
		createdDate: ts ? ymd(ts) : "",
		createdTime: ts ? hm(ts) : "",
		blockId: s.includeBlockIds ? `^cp-${c.id}` : "",
		createdISO: ts ? new Date(ts * 1000).toISOString() : "",
		createdTimestamp: ts || "",
		start_offset: c.start_offset ?? "",
		timestamps: s.includeTimestamps && !!ts,
	};
}

/** Body of the managed zone, markers included. Deterministic: same input → same output. */
export function renderZone(book: BookState, s: Settings): string {
	const list = Object.values(book.clippings).sort(compareClippings);
	const parts: string[] = [BEGIN];
	let lastChapter: string | null = null;
	for (const c of list) {
		const ch = (c.chapter ?? "").trim();
		if (s.groupByChapter && ch && ch !== lastChapter) {
			parts.push(`## ${ch}`);
			lastChapter = ch;
		}
		parts.push(render(s.highlightTemplate, clippingCtx(c, s)).replace(/\n{3,}/g, "\n\n").trim());
	}
	parts.push(END);
	return parts.join("\n\n");
}

export function noteCtx(doc: string, b: BookState, lastSyncISO: string): Ctx {
	return {
		title: bookTitle(b, doc),
		author: b.author ?? "",
		filename: b.filename ?? "",
		document: doc,
		coverUrl: b.coverUrl ?? "",
		lastSyncISO,
		clippingsCount: Object.keys(b.clippings).length,
	};
}

export function renderFileName(doc: string, b: BookState, s: Settings): string {
	const name = sanitizeFilename(render(s.filenameTemplate || "{{title}}", noteCtx(doc, b, "")));
	return name;
}

/** Full content for a brand-new note. */
export function renderNewNote(doc: string, b: BookState, s: Settings, lastSyncISO: string): string {
	const zone = renderZone(b, s);
	const withPlaceholder = render(s.noteTemplate, { ...noteCtx(doc, b, lastSyncISO), clippings: "\u0000ZONE\u0000" });
	if (withPlaceholder.includes("\u0000ZONE\u0000")) return withPlaceholder.replace("\u0000ZONE\u0000", () => zone);
	return withPlaceholder.replace(/\s*$/, "\n\n") + zone + "\n";
}

/** Replace the managed zone in existing content; append it if absent. Everything else is untouched. */
export function applyZone(existing: string, zone: string): string {
	const i = existing.indexOf(BEGIN);
	if (i >= 0) {
		const j = existing.indexOf(END, i);
		if (j >= 0) return existing.slice(0, i) + zone + existing.slice(j + END.length);
	}
	return existing.replace(/\s*$/, "") + "\n\n" + zone + "\n";
}
