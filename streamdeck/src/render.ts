/** SVG drawing for keys (144×144) and touch-strip segments (200×100). */

export const C = {
	bg: "#0d1117",
	panel: "#161b22",
	text: "#e6edf3",
	muted: "#8b949e",
	ok: "#3fb950",
	warn: "#d29922",
	bad: "#f85149",
	info: "#58a6ff",
	track: "#30363d",
};

const FONT = "Helvetica Neue, Helvetica, Arial, sans-serif";

export function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Cut to `max` characters with an ellipsis. */
export function clip(s: string, max: number): string {
	return s.length <= max ? s : `${s.slice(0, Math.max(0, max - 1))}…`;
}

export function dataUrl(svg: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function text(x: number, y: number, s: string, size: number, fill: string, opts: { weight?: number; anchor?: string } = {}): string {
	return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${opts.weight ?? 400}" fill="${fill}" text-anchor="${opts.anchor ?? "start"}">${esc(s)}</text>`;
}

/** A key: label on top, a big value, an optional line under it. `alert` fills the key. */
export function keySvg(k: { label: string; value: string; color: string; sub?: string; alert?: boolean; dim?: boolean }): string {
	const bg = k.alert ? k.color : C.bg;
	const fg = k.alert ? C.bg : k.color;
	const labelFg = k.alert ? C.bg : C.muted;
	const size = k.value.length > 4 ? 40 : 60;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
<g opacity="${k.dim ? 0.45 : 1}">
<rect width="144" height="144" rx="16" fill="${bg}"/>
${text(72, 30, k.label.toUpperCase(), 17, labelFg, { weight: 700, anchor: "middle" })}
${text(72, 98, k.value, size, fg, { weight: 700, anchor: "middle" })}
${k.sub ? text(72, 128, clip(k.sub, 16), 16, labelFg, { anchor: "middle" }) : ""}
</g>
</svg>`;
}

/** A strip segment. */
export type Strip = {
	title: string;
	/** Position in the pages, e.g. "2/5". */
	pager?: string;
	big?: { text: string; color: string };
	lines?: { text: string; color?: string }[];
	/** 0..100, drawn as a bar at the bottom. */
	bar?: { pct: number; color: string };
	badge?: { text: string; color: string };
};

export function stripSvg(s: Strip): string {
	const parts: string[] = [`<rect width="200" height="100" fill="${C.bg}"/>`];
	parts.push(text(10, 20, clip(s.title, s.pager ? 17 : 22), 16, C.text, { weight: 700 }));
	if (s.pager) parts.push(text(190, 20, s.pager, 13, C.muted, { anchor: "end" }));
	let y = 30;
	if (s.badge) {
		const w = Math.min(180, 12 + s.badge.text.length * 8);
		parts.push(`<rect x="10" y="${y}" width="${w}" height="20" rx="10" fill="${s.badge.color}"/>`);
		parts.push(text(10 + w / 2, y + 15, s.badge.text, 13, C.bg, { weight: 700, anchor: "middle" }));
		y += 26;
	}
	if (s.big) {
		parts.push(text(10, y + 30, s.big.text, 32, s.big.color, { weight: 700 }));
		y += 38;
	}
	for (const l of s.lines ?? []) {
		if (y > 88) break;
		parts.push(text(10, y + 14, clip(l.text, 26), 14, l.color ?? C.muted));
		y += 18;
	}
	if (s.bar) {
		const w = Math.round((Math.max(0, Math.min(100, s.bar.pct)) / 100) * 180);
		parts.push(`<rect x="10" y="88" width="180" height="6" rx="3" fill="${C.track}"/>`);
		parts.push(`<rect x="10" y="88" width="${w}" height="6" rx="3" fill="${s.bar.color}"/>`);
	}
	return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">${parts.join("")}</svg>`;
}

/** 90 → "1m30s", 5400 → "1h30m", 200000 → "2d7h". */
export function dur(seconds: number | null | undefined): string {
	const s = Math.max(0, Math.floor(seconds ?? 0));
	if (s < 60) return `${s}s`;
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) {
		const m = Math.floor((s % 3600) / 60);
		return `${Math.floor(s / 3600)}h${m ? `${String(m).padStart(2, "0")}m` : ""}`;
	}
	const h = Math.floor((s % 86400) / 3600);
	return `${Math.floor(s / 86400)}d${h ? `${h}h` : ""}`;
}

/** Green under 60, amber under 85, red from 85. */
export function pctColor(pct: number): string {
	return pct >= 85 ? C.bad : pct >= 60 ? C.warn : C.ok;
}
