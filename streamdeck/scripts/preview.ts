/**
 * Draws the whole deck (4 strips over 8 keys, Stream Deck + layout) from a snapshot into one SVG,
 * to check the views without the device: `npm run preview [snapshot.json] [repo] [page]`.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { dataUrl, keySvg, stripSvg } from "../src/render";
import type { Snapshot } from "../src/snapshot";
import { agentsStrip, keyView, type KeyId, prsStrip, repoStrip, type Selection, usageStrip } from "../src/views";

const [file, repo = "0", page = "0", out = "preview.svg"] = process.argv.slice(2);
const snap = JSON.parse(readFileSync(file ?? 0, "utf8")) as Snapshot;
const p = Number(page);
const sel: Selection = { repo: Number(repo), agents: p, prs: p, usage: p };

const keyIds: KeyId[] = ["needs-you", "merge-ready", "gate-fail", "stalled", "over-budget", "to-review", "waiting", "weekly"];
const img = (x: number, y: number, w: number, h: number, svg: string) =>
	`<image x="${x}" y="${y}" width="${w}" height="${h}" href="${dataUrl(svg)}"/>`;

const parts: string[] = [];
keyIds.forEach((id, i) => {
	const v = keyView(id, snap);
	parts.push(img(20 + (i % 4) * 200, 20 + Math.floor(i / 4) * 170, 144, 144, keySvg(v)));
});
[repoStrip, agentsStrip, prsStrip, usageStrip].forEach((f, i) => {
	parts.push(img(i * 200, 370, 200, 100, stripSvg(f(snap, sel))));
});
writeFileSync(
	out,
	`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="490"><rect width="800" height="490" fill="#000"/>${parts.join("")}</svg>`,
);
console.log(out);
