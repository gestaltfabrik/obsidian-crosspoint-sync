import type { CrossPointClient } from "./api";
import type { BookState, Clipping, PluginData } from "./types";
import { resolveUrl } from "./url";

export function emptyBook(): BookState {
	return {
		title: null, author: null, filename: null, coverUrl: null,
		since: 0, clippings: {}, notePath: null, lastName: null, dirty: false,
	};
}

export interface SyncStats {
	books: number;
	changedBooks: number;
	clippings: number;
}

export interface SyncOptions {
	client: CrossPointClient;
	data: PluginData;
	serverUrl: string;
	/** Reset every cursor to 0 (cache kept) and mark everything dirty. */
	force?: boolean;
	concurrency?: number;
	onProgress?: (msg: string) => void;
}

function sameClipping(a: Clipping, b: Clipping): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

export async function runSync(o: SyncOptions): Promise<SyncStats> {
	const { client, data } = o;

	// 1. Discover books + metadata.
	for await (const it of client.listProgress()) {
		let b = data.books[it.document];
		if (!b) b = data.books[it.document] = emptyBook();
		const meta = {
			title: it.title ?? null,
			author: it.author ?? null,
			filename: it.filename ?? null,
			coverUrl: resolveUrl(o.serverUrl, it.cover_url),
		};
		if (meta.title !== b.title || meta.author !== b.author || meta.filename !== b.filename || meta.coverUrl !== b.coverUrl) {
			Object.assign(b, meta);
			b.dirty = true;
		}
	}

	const ids = Object.keys(data.books);
	if (o.force) {
		for (const id of ids) {
			data.books[id]!.since = 0;
			data.books[id]!.dirty = true;
		}
	}

	// 2. Delta per book, small concurrency pool.
	let next = 0;
	const worker = async () => {
		while (next < ids.length) {
			const id = ids[next++]!;
			const b = data.books[id]!;
			let since = b.since;
			for (;;) {
				const r = await client.getClippingsDelta(id, since, 100);
				for (const c of r.items) {
					if (c.deleted) {
						if (b.clippings[c.id]) { delete b.clippings[c.id]; b.dirty = true; }
					} else {
						const old = b.clippings[c.id];
						if (!old || !sameClipping(old, c)) { b.clippings[c.id] = c; b.dirty = true; }
					}
				}
				const until = r.until ?? since;
				const progressed = until > since;
				b.since = Math.max(b.since, until);
				since = until;
				if (!r.more || !progressed) break;
			}
			o.onProgress?.(`${b.title ?? id}`);
		}
	};
	await Promise.all(Array.from({ length: Math.min(o.concurrency ?? 3, ids.length) }, worker));

	let changed = 0, total = 0;
	for (const b of Object.values(data.books)) {
		total += Object.keys(b.clippings).length;
		if (b.dirty) changed++;
	}
	return { books: ids.length, changedBooks: changed, clippings: total };
}
