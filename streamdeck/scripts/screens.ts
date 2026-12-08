/**
 * README screenshots: a Stream Deck + mockup and galleries, drawn with the plugin's own views and
 * renderer from a demo snapshot. `npm run screens` writes ../docs/img/*.png (needs rsvg-convert).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { dataUrl, keySvg, stripSvg, type Strip } from "../src/render";
import type { Snapshot } from "../src/snapshot";
import { agentItems, agentsStrip, keyView, type KeyId, prItems, prsStrip, repoChoices, repoStrip, type Selection, usageStrip } from "../src/views";

const [demoFile, outDir] = process.argv.slice(2);
const demo = JSON.parse(readFileSync(demoFile, "utf8")) as Snapshot;
const now = demo.generated_at * 1000;
const calm: Snapshot = {
	...demo,
	repos: [demo.repos[2]],
	usage: { fetched_at: demo.generated_at, limits: demo.usage!.limits.map((l) => ({ ...l, pct: Math.round(l.pct / 3) })) },
	totals: { needs_you: 0, merge_ready: 0, gate_fail: 0, stalled: 0, over_budget: 0, to_review: 0, agents: 0, waiting_pct: 9 },
};

const KEYS: KeyId[] = ["needs-you", "merge-ready", "gate-fail", "stalled", "over-budget", "to-review", "waiting", "weekly"];
const FONT = "Helvetica Neue, Helvetica, Arial, sans-serif";
const sel = (s: Partial<Selection> = {}): Selection => ({ repo: 0, agents: 0, prs: 0, usage: 0, ...s });
const img = (x: number, y: number, w: number, h: number, svg: string, opacity = 1) =>
	`<image x="${x}" y="${y}" width="${w}" height="${h}" opacity="${opacity}" href="${dataUrl(svg)}"/>`;
const label = (x: number, y: number, s: string, size = 18, fill = "#8b949e", anchor = "middle", weight = 400) =>
	`<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${s}</text>`;

function strips(snap: Snapshot, s: Selection): Strip[] {
	return [repoStrip(snap, s), agentsStrip(snap, s, now), prsStrip(snap, s), usageStrip(snap, s)];
}

/** A dial: knurled ring, cap, and (when turned) a rotation arrow. */
function dial(cx: number, cy: number, active: boolean): string {
	const ticks = Array.from({ length: 48 }, (_, i) => {
		const a = (i / 48) * Math.PI * 2;
		const [r1, r2] = [50, 56];
		return `<line x1="${cx + r1 * Math.cos(a)}" y1="${cy + r1 * Math.sin(a)}" x2="${cx + r2 * Math.cos(a)}" y2="${cy + r2 * Math.sin(a)}" stroke="#3a3f47" stroke-width="2"/>`;
	}).join("");
	const arrow = active
		? `<path d="M ${cx - 46} ${cy - 46} A 65 65 0 0 1 ${cx + 46} ${cy - 46}" fill="none" stroke="#58a6ff" stroke-width="5" stroke-linecap="round"/>
		   <path d="M ${cx + 46} ${cy - 46} l -2 -16 M ${cx + 46} ${cy - 46} l -16 2" stroke="#58a6ff" stroke-width="5" stroke-linecap="round"/>`
		: "";
	return `<circle cx="${cx}" cy="${cy}" r="57" fill="#15171b"/>${ticks}
<circle cx="${cx}" cy="${cy}" r="46" fill="url(#cap)" stroke="${active ? "#58a6ff" : "#2a2e35"}" stroke-width="${active ? 3 : 1.5}"/>${arrow}`;
}

/** The whole Stream Deck +: 8 keys, the touch strip (4 segments), 4 dials. */
function device(snap: Snapshot, s: Selection, opts: { turned?: number; stale?: boolean; blinkOff?: boolean; caption?: string } = {}): string {
	const W = 960;
	const op = opts.stale ? 0.5 : 1;
	const parts: string[] = [];
	parts.push(`<defs>
<linearGradient id="body" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2d33"/><stop offset="1" stop-color="#16181c"/></linearGradient>
<radialGradient id="cap" cx="0.4" cy="0.35" r="0.8"><stop offset="0" stop-color="#3b4049"/><stop offset="1" stop-color="#1b1e23"/></radialGradient>
</defs>`);
	parts.push(`<rect width="${W}" height="${opts.caption ? 820 : 770}" fill="#ffffff"/>`);
	parts.push(`<rect x="30" y="30" width="900" height="710" rx="56" fill="url(#body)" stroke="#0b0c0e" stroke-width="3"/>`);
	KEYS.forEach((id, i) => {
		const x = 120 + (i % 4) * 190;
		const y = 70 + Math.floor(i / 4) * 190;
		const v = keyView(id, snap);
		parts.push(`<rect x="${x - 6}" y="${y - 6}" width="162" height="162" rx="24" fill="#0b0c0e"/>`);
		parts.push(img(x, y, 150, 150, keySvg({ ...v, alert: v.alert && !(v.blink && opts.blinkOff), dim: opts.stale })));
	});
	parts.push(`<rect x="110" y="450" width="740" height="110" rx="14" fill="#0b0c0e"/>`);
	strips(snap, s).forEach((st, i) => {
		parts.push(img(120 + i * 180, 455, 180, 90, stripSvg(st), op));
		if (i > 0) parts.push(`<line x1="${120 + i * 180}" y1="458" x2="${120 + i * 180}" y2="542" stroke="#30363d" stroke-width="1"/>`);
	});
	for (let i = 0; i < 4; i++) parts.push(dial(210 + i * 180, 650, opts.turned === i));
	if (opts.caption) parts.push(label(W / 2, 795, opts.caption, 22, "#24292f", "middle", 600));
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${opts.caption ? 820 : 770}">${parts.join("")}</svg>`;
}

/** A row of strip pages with the page number under each. */
function gallery(title: string, pages: Strip[], cols = 4): string {
	const cw = 220;
	const rows = Math.ceil(pages.length / cols);
	const W = 40 + cols * cw;
	const H = 70 + rows * 150;
	const parts = [`<rect width="${W}" height="${H}" fill="#ffffff"/>`, label(20, 40, title, 22, "#24292f", "start", 600)];
	pages.forEach((p, i) => {
		const x = 20 + (i % cols) * cw;
		const y = 60 + Math.floor(i / cols) * 150;
		parts.push(`<rect x="${x - 4}" y="${y - 4}" width="208" height="108" rx="10" fill="#0b0c0e"/>`);
		parts.push(img(x, y, 200, 100, stripSvg(p)));
		parts.push(label(x + 100, y + 128, `turn ${i === 0 ? "· start" : `→ ${i}`}`, 15));
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
}

/** Every key, calm and alerting. */
function keysGallery(): string {
	const W = 40 + 8 * 170;
	const parts = [`<rect width="${W}" height="440" fill="#ffffff"/>`];
	parts.push(label(20, 40, "All clear", 22, "#24292f", "start", 600));
	parts.push(label(20, 245, "Something needs you", 22, "#24292f", "start", 600));
	KEYS.forEach((id, i) => {
		const x = 20 + i * 170;
		parts.push(img(x, 60, 150, 150, keySvg(keyView(id, calm))));
		parts.push(img(x, 265, 150, 150, keySvg(keyView(id, demo))));
	});
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="440">${parts.join("")}</svg>`;
}

mkdirSync(outDir, { recursive: true });
function write(name: string, svg: string): void {
	const svgPath = path.join(outDir, `${name}.svg`);
	writeFileSync(svgPath, svg);
	execFileSync("rsvg-convert", [svgPath, "-o", path.join(outDir, `${name}.png`)]);
	console.log(`${name}.png`);
}

const billing = repoChoices(demo).findIndex((c) => !c.all && c.repo.slug === "acme/billing-api");
write("deck-all", device(demo, sel(), { caption: "Every repo at a glance: keys total everything, the strip shows the selected repo" }));
write("deck-repo", device(demo, sel({ repo: billing }), { turned: 0, caption: "Turn the Repo dial: Agents and PRs follow the repo you picked" }));
write("deck-agents", device(demo, sel({ agents: 2 }), { turned: 1, caption: "Turn Agents to page through cards and review loops" }));
write("deck-calm", device(calm, sel(), { caption: "Nothing needs you: green keys, quiet strip" }));
write("deck-stale", device(demo, sel(), { stale: true, caption: "snapshot.sh failing for over a minute: everything dims" }));
write("strips-repo", gallery("Repo dial: All, then each repo (the ones that need you first)", repoChoices(demo).map((_, i) => repoStrip(demo, sel({ repo: i })))));
write("strips-agents", gallery("Agents dial: cards and loops, the ones that need you first", agentItems(demo.repos).map((_, i) => agentsStrip(demo, sel({ agents: i }), now))));
write("strips-prs", gallery("PRs dial: PRs to review first, then mine, with their review loop", prItems(demo.repos).map((_, i) => prsStrip(demo, sel({ prs: i })))));
write("strips-usage", gallery("Usage dial: the limits /usage reports", demo.usage!.limits.map((_, i) => usageStrip(demo, sel({ usage: i }))), 3));
write("keys", keysGallery());
