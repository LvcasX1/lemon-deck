/** Pure views: snapshot + what the dials point at → what each key and strip shows. */
import { C, dur, pctColor, type Strip } from "./render";
import type { Card, DeckState, Loop, PR, Repo, Snapshot } from "./snapshot";

/** Where each dial points. Repo 0 is "All". */
export type Selection = { repo: number; agents: number; prs: number; usage: number };

/** A snapshot older than this (the poller failing) is drawn dimmed. */
const STALE_MS = 60_000;

export function isStale(state: DeckState, now = Date.now()): boolean {
	return state.snapshot === null || now - state.fetchedAt > STALE_MS;
}

/** Index modulo length, for pages that wrap around. */
export function wrap(i: number, length: number): number {
	return length <= 0 ? 0 : ((i % length) + length) % length;
}

/** 1 → "1 card", 2 → "2 cards". */
export function plural(n: number, word: string): string {
	return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function short(slug: string): string {
	return slug.split("/").pop() ?? slug;
}

/** The repos the Repo dial cycles through, "All" first. */
export function repoChoices(snap: Snapshot | null): ({ all: true } | { all: false; repo: Repo })[] {
	return [{ all: true }, ...(snap?.repos ?? []).map((repo) => ({ all: false as const, repo }))];
}

/** The repos the selection covers: all of them, or the one picked. */
export function selectedRepos(snap: Snapshot | null, sel: Selection): Repo[] {
	const choices = repoChoices(snap);
	const c = choices[wrap(sel.repo, choices.length)];
	return c.all ? (snap?.repos ?? []) : [c.repo];
}

function attention(repos: Repo[]): number {
	return repos.reduce(
		(n, r) =>
			n +
			r.cards.filter((c) => c.stage === "needs-human" || c.stage === "merge").length +
			r.loops.filter((l) => l.view === "question" || l.stalled).length,
		0,
	);
}

export function repoStrip(snap: Snapshot | null, sel: Selection): Strip {
	const choices = repoChoices(snap);
	const i = wrap(sel.repo, choices.length);
	const c = choices[i];
	const repos = c.all ? (snap?.repos ?? []) : [c.repo];
	const cards = repos.reduce((n, r) => n + r.cards.length, 0);
	const loops = repos.reduce((n, r) => n + r.loops.length, 0);
	const mine = repos.reduce((n, r) => n + r.prs.mine.length, 0);
	const rev = repos.reduce((n, r) => n + r.prs.reviewing.length, 0);
	const need = attention(repos);
	const stuck = repos.reduce((n, r) => n + r.cards.filter((c) => c.stuck).length, 0);
	return {
		title: c.all ? `All · ${plural(repos.length, "repo")}` : short(c.repo.slug),
		pager: `${i + 1}/${choices.length}`,
		badge: need > 0 ? { text: `${need} need you`, color: C.bad } : undefined,
		lines: [
			{ text: `${plural(cards, "card")} · ${plural(loops, "loop")}`, color: C.text },
			{ text: `${mine} mine · ${rev} to review` },
			...(stuck > 0
				? [{ text: `${stuck} card${stuck > 1 ? "s" : ""} stuck`, color: C.warn }]
				: need === 0
					? [{ text: "all clear", color: C.ok }]
					: []),
		],
	};
}

/** One page of the Agents dial: a card or a loop. */
type AgentItem = { kind: "card"; slug: string; card: Card } | { kind: "loop"; slug: string; loop: Loop };

export function agentItems(repos: Repo[]): AgentItem[] {
	const items: AgentItem[] = [];
	for (const r of repos) {
		for (const card of r.cards) items.push({ kind: "card", slug: r.slug, card });
		for (const loop of r.loops) items.push({ kind: "loop", slug: r.slug, loop });
	}
	// The ones that need me first.
	const rank = (it: AgentItem): number =>
		it.kind === "card"
			? it.card.stage === "needs-human" ? 0 : it.card.stage === "merge" ? 1 : it.card.gate === "FAIL" ? 2 : it.card.stuck ? 3 : 4
			: it.loop.view === "question" || it.loop.stalled ? 0 : 3;
	return items.sort((a, b) => rank(a) - rank(b));
}

function stageColor(card: Card): string {
	if (card.stage === "needs-human") return C.bad;
	if (card.stage === "merge") return C.warn;
	if (card.gate === "FAIL") return C.bad;
	if (card.stuck) return C.warn;
	if (["implement", "gate", "internal-review", "in-review", "spec"].includes(card.stage)) return C.info;
	return C.muted;
}

function loopColor(loop: Loop): string {
	if (loop.view === "question" || loop.stalled) return C.bad;
	if (loop.view === "working" || loop.view === "checks") return C.info;
	if (loop.view === "approved") return C.ok;
	return C.muted;
}

export function agentsStrip(snap: Snapshot | null, sel: Selection, now = Date.now()): Strip {
	const repos = selectedRepos(snap, sel);
	const items = agentItems(repos);
	if (items.length === 0) return { title: "Agents", lines: [{ text: "nothing running", color: C.ok }] };
	const i = wrap(sel.agents, items.length);
	const it = items[i];
	const pager = `${i + 1}/${items.length}`;
	if (it.kind === "card") {
		const c = it.card;
		const since = c.since ? dur((now - Date.parse(c.since)) / 1000) : "";
		const round = c.round_limit ? `r${c.round}/${c.round_limit}` : `r${c.round}`;
		const cost = c.cost_usd !== null ? `$${c.cost_usd.toFixed(0)}` : "";
		const delta = c.delta_pct !== null ? ` ${c.delta_pct >= 0 ? "+" : ""}${c.delta_pct}%` : "";
		return {
			title: c.key,
			pager,
			badge: { text: c.stuck ? `${c.stage} · stuck` : c.stage, color: stageColor(c) },
			lines: [
				{ text: [round, c.pr ? `#${c.pr}` : "", since].filter(Boolean).join(" · "), color: C.text },
				{ text: c.needs_human ?? (`${cost}${delta}`.trim() || short(it.slug)) },
			],
		};
	}
	const l = it.loop;
	return {
		title: `#${l.pr} ${l.mode}`,
		pager,
		badge: { text: l.stalled ? "stalled" : l.view, color: loopColor(l) },
		lines: [
			{ text: [l.round ? `r${l.round}` : "", l.phase_age !== null ? `${dur(l.phase_age)} in phase` : ""].filter(Boolean).join(" · "), color: C.text },
			{ text: short(it.slug) },
		],
	};
}

type PrItem = { slug: string; pr: PR; mine: boolean; loop: Loop | undefined };

export function prItems(repos: Repo[]): PrItem[] {
	const items: PrItem[] = [];
	for (const r of repos) {
		const loopOf = (n: number) => r.loops.find((l) => l.pr === n);
		for (const pr of r.prs.reviewing) items.push({ slug: r.slug, pr, mine: false, loop: loopOf(pr.number) });
		for (const pr of r.prs.mine) items.push({ slug: r.slug, pr, mine: true, loop: loopOf(pr.number) });
	}
	// PRs waiting on my review first, across every repo (a stable sort keeps the repo order).
	return items.sort((a, b) => Number(a.mine) - Number(b.mine));
}

export function prsStrip(snap: Snapshot | null, sel: Selection): Strip {
	const repos = selectedRepos(snap, sel);
	const items = prItems(repos);
	if (items.length === 0) return { title: "PRs", lines: [{ text: "no open PRs", color: C.ok }] };
	const i = wrap(sel.prs, items.length);
	const it = items[i];
	const loop = it.loop
		? { text: `loop ${it.loop.mode} · ${it.loop.stalled ? "stalled" : it.loop.view}`, color: loopColor(it.loop) }
		: { text: it.pr.draft ? "draft" : "no review loop" };
	return {
		title: `#${it.pr.number} ${short(it.slug)}`,
		pager: `${i + 1}/${items.length}`,
		badge: it.mine ? { text: "mine", color: C.info } : { text: "to review", color: C.warn },
		lines: [
			{ text: it.pr.title, color: C.text },
			loop,
		],
	};
}

export function usageStrip(snap: Snapshot | null, sel: Selection): Strip {
	const limits = snap?.usage?.limits ?? [];
	if (limits.length === 0) return { title: "Usage", lines: [{ text: "waiting for /usage…" }] };
	const i = wrap(sel.usage, limits.length);
	const l = limits[i];
	const title = l.name === "session" ? "5h session" : l.name === "week" ? "Week · all" : `Week · ${l.label.replace(/^week \(|\)$/g, "")}`;
	return {
		title,
		pager: `${i + 1}/${limits.length}`,
		big: { text: `${l.pct}%`, color: pctColor(l.pct) },
		lines: [{ text: `resets ${l.resets}` }],
		bar: { pct: l.pct, color: pctColor(l.pct) },
	};
}

/** The keys: one metric each, across every repo. */
export type KeyId = "needs-you" | "merge-ready" | "gate-fail" | "stalled" | "over-budget" | "to-review" | "waiting" | "weekly";

export type KeyView = { label: string; value: string; color: string; sub?: string; alert?: boolean; blink?: boolean };

export function keyView(id: KeyId, snap: Snapshot | null): KeyView {
	const t = snap?.totals;
	const count = (label: string, n: number | undefined, color: string, opts: { blink?: boolean; sub?: string } = {}): KeyView => ({
		label,
		value: n === undefined ? "–" : String(n),
		color: n ? color : C.ok,
		alert: !!n,
		blink: !!n && opts.blink,
		sub: n ? opts.sub : "clear",
	});
	switch (id) {
		case "needs-you":
			return count("Needs you", t?.needs_you, C.bad, { blink: true, sub: firstNeed(snap) });
		case "merge-ready":
			return count("Merge", t?.merge_ready, C.warn);
		case "gate-fail":
			return count("Gate fail", t?.gate_fail, C.bad);
		case "stalled":
			return count("Stalled", t?.stalled, C.bad);
		case "over-budget":
			return count("Budget", t?.over_budget, C.warn, { sub: "over baseline" });
		case "to-review":
			return { ...count("Review", t?.to_review, C.info), alert: false, color: t?.to_review ? C.info : C.ok, sub: t?.to_review ? "PRs waiting" : "clear" };
		case "waiting": {
			const w = t?.waiting_pct;
			if (w === null || w === undefined) return { label: "Waiting", value: "–", color: C.muted, sub: "no data" };
			return { label: "Waiting", value: `${w}%`, color: w >= 35 ? C.bad : w >= 20 ? C.warn : C.ok, sub: "on a person" };
		}
		case "weekly": {
			const week = snap?.usage?.limits.find((l) => l.name === "week");
			if (!week) return { label: "Week", value: "–", color: C.muted, sub: "no data" };
			return { label: "Week", value: `${week.pct}%`, color: pctColor(week.pct), sub: week.resets.replace(/ at /, " ") };
		}
	}
}

/** The first thing that needs me, for the Needs you key's line. */
function firstNeed(snap: Snapshot | null): string | undefined {
	for (const r of snap?.repos ?? []) {
		const card = r.cards.find((c) => c.stage === "needs-human");
		if (card) return card.key;
		const loop = r.loops.find((l) => l.view === "question");
		if (loop) return `#${loop.pr} ${short(r.slug)}`;
	}
	return undefined;
}
