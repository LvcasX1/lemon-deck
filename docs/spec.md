# lemon-deck — Stream Deck+ dashboard for my lemon workflow

Read-only dashboard. No key or dial press changes anything; turning a dial only pages views.

## Parts

1. `snapshot.sh` — gathers everything into one JSON document on stdout. Reads only.
2. Stream Deck plugin (Elgato SDK, TypeScript) — runs `snapshot.sh` every 5 s, draws keys and
   the four touch-strip segments. No logic of its own beyond layout. (Milestone 2.)

## Sources

| Source | How | Refresh |
|---|---|---|
| Local clones | `find <roots> -maxdepth <scan_depth, 5> -name .git` → `git remote get-url origin` → `owner/repo` → path | 10 min (cached) |
| Factory cards | `<clone>/.claude/lemon/cards/*/state.json` (+ `usage.json` next to it when present) | every run |
| Review loops | lemon's `review-loop-status.sh --json` (installed plugin copy); a loop whose PR is MERGED or CLOSED (`gh pr view --json state`) is dropped | every run; PR state 5 min (cached) |
| My PRs | `gh search prs --author @me --state open` | 60 s (cached) |
| PRs to review | `gh search prs --review-requested @me --state open` | 60 s (cached) |
| Plan limits | `claude -p /usage --no-session-persistence --output-format json` (no model call, ~5 s, real numbers) | 120 s (cached) |

A repo appears when it has an active card, a running loop, or an open PR of mine / to review whose
repo is cloned under a root (`pr_scope: "local"`, the default; `"all"` keeps every PR).

## Snapshot shape

```json
{
  "generated_at": 1796689102,
  "usage": { "fetched_at": 0, "limits": [{ "name": "session", "pct": 18, "resets": "Dec 8 at 1:30am" }] },
  "repos": [{
    "slug": "LemontechSA/x", "path": "/Users/…/x",
    "cards": [{ "key": "RGK-1", "stage": "in-review", "round": 2, "round_limit": 3, "pr": 94,
                "agents": ["implement"], "since": "…", "needs_human": null, "waiting": null,
                "gate": "PASS", "cost_usd": 45.8, "delta_pct": 499, "waiting_s": 6055, "wall_s": 19149 }],
    "loops": [{ "pr": 94, "mode": "fix", "view": "checks", "round": 2, "age": 120, "phase_age": 300 }],
    "prs": { "mine": [{ "number": 94, "title": "…", "draft": false }], "reviewing": [] }
  }],
  "unmatched_loops": [],
  "totals": { "needs_you": 0, "merge_ready": 0, "gate_fail": 0, "stalled": 0, "over_budget": 0,
              "to_review": 0, "agents": 0, "waiting_pct": null }
}
```

### Totals

- `needs_you` — cards in `needs-human` + loops in phase `question`.
- `merge_ready` — cards in stage `merge`.
- `gate_fail` — cards whose last gate (any repo) is not PASS.
- `stalled` — loops whose view is `stale`, or `working` with no update for `stalled_minutes`.
- `over_budget` — cards with `delta_pct` > `over_budget_pct`.
- `stuck` — cards whose stage has not moved for `stuck_hours` (24), except needs-human, merge and waiting.
- `to_review` — review-requested PRs.
- `agents` — recorded agents of cards in spec/implement/gate/internal-review/in-review + running loops
  (an agent id stays recorded after its run, so other stages don't count).
- `waiting_pct` — Σ waiting / Σ wall over active cards with a usage.json; null when none.

## Config (`config.json`, optional)

`roots` (default `["~/Work"]`), `pr_scope` (`local`|`all`), `over_budget_pct` (200),
`stalled_minutes` (20), `ignore_repos` ([]), `stale_pr_days` (30: a PR of mine untouched longer is dropped), `scan_depth` (5), `stuck_hours` (24).

Repos are ordered: needing me first (needs-human, merge, loop question/stalled), then to-review, then busiest.

## Known lemon quirk

Older loop status files are named `__<PR>__<mode>.json` (empty repo). The snapshot maps such a loop
to a repo by PR number when exactly one of my / to-review PRs has it; otherwise it lands in
`unmatched_loops`.

## Deck layout (milestone 2)

Dial 1 repo (+ "All"), dial 2 agents, dial 3 PRs (mine / reviewing), dial 4 usage.
Keys (totals across repos): Needs you, Merge ready, Gate FAIL, Stalled, Over budget, To review,
Waiting %, Weekly reset.
