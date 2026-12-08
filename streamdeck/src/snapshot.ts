import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** One card of lemon's factory, as snapshot.sh reports it. */
export type Card = {
	key: string;
	summary: string | null;
	stage: string;
	round: number;
	round_limit: number | null;
	agents: string[];
	since: string | null;
	needs_human: string | null;
	waiting: unknown;
	pr: number | null;
	gate: "PASS" | "FAIL" | null;
	cost_usd: number | null;
	delta_pct: number | null;
	waiting_s: number | null;
	wall_s: number | null;
	/** The stage has not moved for stuck_hours (and is not a wait on a person by design). */
	stuck: boolean;
};

/** A review-loop loop. */
export type Loop = {
	pr: number;
	mode: "fix" | "comment";
	view: string;
	phase: string;
	round: number | null;
	watching: boolean;
	age: number | null;
	phase_age: number | null;
	stalled: boolean;
	pr_state: "OPEN" | "MERGED" | "CLOSED" | null;
};

export type PR = { number: number; title: string; draft: boolean; url: string; updated_at: string };

export type Repo = {
	slug: string;
	path: string | null;
	cards: Card[];
	loops: Loop[];
	prs: { mine: PR[]; reviewing: PR[] };
};

export type Limit = { name: string; label: string; pct: number; resets: string; tz: string | null };

export type Totals = {
	needs_you: number;
	merge_ready: number;
	gate_fail: number;
	stalled: number;
	over_budget: number;
	stuck: number;
	to_review: number;
	agents: number;
	waiting_pct: number | null;
};

export type Snapshot = {
	generated_at: number;
	usage: { fetched_at: number; limits: Limit[] } | null;
	repos: Repo[];
	unmatched_loops: Loop[];
	totals: Totals;
};

/** What the actions draw from: the last good snapshot, and whether it is current. */
export type DeckState = { snapshot: Snapshot | null; error: string | null; fetchedAt: number };

/**
 * snapshot.sh: LEMON_DECK_SNAPSHOT, else the one of this repo (the plugin folder is linked from
 * lemon-deck/streamdeck, and Node runs the real path), else ~/Work/personal/lemon-deck.
 */
function snapshotPath(): string {
	if (process.env.LEMON_DECK_SNAPSHOT) return process.env.LEMON_DECK_SNAPSHOT;
	const here = path.dirname(fileURLToPath(import.meta.url));
	const inRepo = path.resolve(here, "../../../snapshot.sh");
	if (existsSync(inRepo)) return inRepo;
	return path.join(homedir(), "Work/personal/lemon-deck/snapshot.sh");
}

/** Stream Deck starts plugins with a bare PATH: add where jq, gh, git and claude live. */
function toolPath(): string {
	const home = homedir();
	const extra = ["/opt/homebrew/bin", "/usr/local/bin", path.join(home, ".local/bin"), "/usr/bin", "/bin", "/usr/sbin", "/sbin"];
	return [...extra, ...(process.env.PATH ?? "").split(":")].filter((p, i, all) => p && all.indexOf(p) === i).join(":");
}

type Listener = (state: DeckState) => void;

/** Runs snapshot.sh every `intervalMs`, one run at a time, and tells listeners of each result. */
export class SnapshotPoller {
	private state: DeckState = { snapshot: null, error: null, fetchedAt: 0 };
	private listeners = new Set<Listener>();
	private timer: NodeJS.Timeout | undefined;
	private running = false;

	constructor(private readonly intervalMs = 5000) {}

	get current(): DeckState {
		return this.state;
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	start(): void {
		if (this.timer) return;
		void this.tick();
		this.timer = setInterval(() => void this.tick(), this.intervalMs);
	}

	private async tick(): Promise<void> {
		if (this.running) return;
		this.running = true;
		try {
			const out = await run(snapshotPath());
			this.state = { snapshot: JSON.parse(out) as Snapshot, error: null, fetchedAt: Date.now() };
		} catch (err) {
			// Keep the last good snapshot: the keys show it as stale.
			this.state = { ...this.state, error: err instanceof Error ? err.message : String(err) };
		} finally {
			this.running = false;
		}
		for (const l of this.listeners) l(this.state);
	}
}

function run(script: string): Promise<string> {
	return new Promise((resolve, reject) => {
		// Run it by its shebang (env bash): the PATH below finds Homebrew's bash before macOS's 3.2.
		execFile(
			script,
			[],
			{ timeout: 30_000, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, PATH: toolPath(), HOME: homedir() } },
			(err, stdout, stderr) => (err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)),
		);
	});
}

export const poller = new SnapshotPoller();
