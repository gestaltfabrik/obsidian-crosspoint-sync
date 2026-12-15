/**
 * Tiny Mustache-like engine: {{var}}, {{{var}}}, {{var|yaml}}, {{#sec}}..{{/sec}}, {{^sec}}..{{/sec}}.
 * No HTML escaping (output is Markdown). Sections are truthy for non-empty strings,
 * non-zero numbers and `true`.
 */
export type Ctx = Record<string, string | number | boolean | null | undefined>;

function truthy(v: Ctx[string]): boolean {
	if (v === null || v === undefined || v === false) return false;
	if (typeof v === "string") return v.trim() !== "";
	if (typeof v === "number") return v !== 0;
	return true;
}

function str(v: Ctx[string]): string {
	return v === null || v === undefined || v === false ? "" : String(v);
}

function applyFilter(value: string, filter: string | undefined): string {
	if (!filter) return value;
	if (filter === "yaml") return JSON.stringify(value);
	return value;
}

export function render(tpl: string, ctx: Ctx): string {
	// Sections (innermost-first is unnecessary: we recurse, matching names non-greedily).
	const sec = /\{\{([#^])\s*([\w.]+)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/;
	let out = tpl;
	for (let guard = 0; guard < 1000; guard++) {
		const m = sec.exec(out);
		if (!m) break;
		const [whole, kind, name, inner] = m as unknown as [string, string, string, string];
		const on = truthy(ctx[name]);
		let rep = (kind === "#") === on ? inner : "";
		// Standalone section tags on their own line: drop the line break to keep output tidy.
		const before = out.slice(0, m.index);
		const after = out.slice(m.index + whole.length);
		const lineStart = before.length === 0 || before.endsWith("\n");
		if (lineStart && after.startsWith("\n") && rep === "") {
			out = before + after.slice(1);
		} else {
			if (lineStart && inner.startsWith("\n")) rep = rep.replace(/^\n/, "");
			const rest = lineStart && rep.endsWith("\n") && after.startsWith("\n") ? after.slice(1) : after;
			out = before + rep + rest;
		}
	}
	out = out.replace(/\{\{\{\s*([\w.]+)\s*\}\}\}/g, (_m, n: string) => str(ctx[n]));
	out = out.replace(/\{\{\s*([\w.]+)(?:\s*\|\s*(\w+))?\s*\}\}/g, (_m, n: string, f?: string) =>
		applyFilter(str(ctx[n]), f),
	);
	return out;
}
