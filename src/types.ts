export interface Clipping {
	id: string;
	spine?: number | null;
	start_page?: number | null;
	end_page?: number | null;
	pages?: number | null;
	start_word?: number | null;
	end_word?: number | null;
	words?: number | null;
	para?: number | null;
	chapter?: string | null;
	text: string;
	note?: string | null;
	color?: string | null;
	created_at?: number | null;
	deleted?: number | boolean | null;
	updated_at?: number | null;
	start_offset?: number | null;
	end_offset?: number | null;
}

export interface ProgressItem {
	document: string;
	title?: string | null;
	author?: string | null;
	filename?: string | null;
	cover_url?: string | null;
}

export interface ProgressPage {
	items: ProgressItem[];
	next: string | null;
}

export interface DeltaPage {
	items: Clipping[];
	until: number | null;
	more: boolean;
}

export interface BookState {
	title: string | null;
	author: string | null;
	filename: string | null;
	coverUrl: string | null;
	/** High-water mark: last `until` received from the server. */
	since: number;
	clippings: Record<string, Clipping>;
	/** Path of the generated note, to follow renames. */
	notePath: string | null;
	/** Base name last computed from the filename template (to detect server-side title changes). */
	lastName: string | null;
	/** True when the note must be (re)rendered. Persisted so a failed write is retried. */
	dirty: boolean;
}

export interface Settings {
	serverUrl: string;
	username: string;
	authKey: string;
	folder: string;
	groupByChapter: boolean;
	createOnlyIfClippings: boolean;
	filenameTemplate: string;
	noteTemplate: string;
	highlightTemplate: string;
	syncOnStartup: boolean;
	autoSyncIntervalMin: number;
	includeTimestamps: boolean;
	includeBlockIds: boolean;
}

export interface PluginData {
	settings: Settings;
	books: Record<string, BookState>;
	lastSyncAt: number | null;
}
