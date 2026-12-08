# lemon deck

A read-only Stream Deck + dashboard for the [lemon](https://github.com/LemontechSA/claude-plugins) workflow: factory cards, review loops, open PRs and Claude plan limits, across every repo you work in.

It answers one question at a glance: **does anything need me right now?** Keys add up everything across every repo. The touch strip lets you look closer, one repo at a time.

### On the real thing

Captured from the Stream Deck app, with live data:

![The plugin running in the Stream Deck app with live data](docs/img/app-live.png)

### Mockups

The rest of the screenshots are **mockups**. The key and strip images come from the plugin's own renderer (`views.ts` and `render.ts`, the same SVGs it sends to the device), drawn from a demo snapshot with made-up repos (`streamdeck/scripts/demo-snapshot.json`) so that every state shows up. The device frame and dials are an illustration, and `rsvg-convert` draws the images, so fonts can differ slightly from Stream Deck's own renderer. Regenerate them with `npm run screens`.

![The deck with every repo selected](docs/img/deck-all.png)

## What it shows

### Keys: totals across every repo

Each key is one number. It stays dark and green while there is nothing to do, and fills with color when there is. **Needs you** blinks.

![Every key, calm and alerting](docs/img/keys.png)

| Key | Counts | Turns |
|---|---|---|
| **Needs you** | cards in `needs-human` + review loops waiting on a `question`; the line under it names the first one | red, blinking |
| **Merge** | cards in stage `merge`, waiting for your yes | amber |
| **Gate fail** | cards whose last gate did not PASS | red |
| **Stalled** | review loops lemon marks stale, or `working` with no update for 20 min | red |
| **Budget** | cards whose cost is over the baseline by more than 200% (`delta_pct` in `usage.json`) | amber |
| **Review** | open PRs waiting for your review | blue |
| **Waiting** | share of card time spent waiting on a person (Σ `time.waiting` / Σ `time.wall`) | green < 20% · amber < 35% · red |
| **Week** | weekly plan limit (all models) and its reset, from `/usage` | green < 60% · amber < 85% · red |

### Dials: turn to look closer

The touch strip shows one segment per dial. Turning a dial pages its segment; pressing does nothing. The **Repo** dial sets the scope: **Agents** and **PRs** show only the repo it points at, or everything when it points at **All**.

![Turning the Repo dial](docs/img/deck-repo.png)

**Repo**: All first, then each repo, with the ones that need you first. A card whose stage has not moved for 24 hours is counted as **stuck**.

![Repo dial pages](docs/img/strips-repo.png)

**Agents**: each factory card (stage, round, PR, time in stage, cost against the baseline, or the question it asks) and each review loop (phase, time in phase). The ones that need you come first. A stuck card gets an amber `· stuck` badge.

![Agents dial pages](docs/img/strips-agents.png)

**PRs**: PRs waiting for your review first, then yours, each with the state of its review loop.

![PRs dial pages](docs/img/strips-prs.png)

**Usage**: the plan limits `/usage` reports: the 5-hour session, the week for all models, and the week for premium models.

![Usage dial pages](docs/img/strips-usage.png)

### Quiet and stale

| Nothing needs you | `snapshot.sh` failing for over a minute |
|---|---|
| ![Calm deck](docs/img/deck-calm.png) | ![Stale deck](docs/img/deck-stale.png) |

## How it works

```
lemon state files ─┐
review-loop status ┤
gh (your PRs)      ├─▶ snapshot.sh ──JSON──▶ Stream Deck plugin ──▶ keys + touch strip
claude -p /usage   ┘     (cached)            (polls every 5 s)
```

- **`snapshot.sh`** gathers everything into one JSON document and only reads: it never changes a card, a loop, a PR or git. Details are in [`docs/spec.md`](docs/spec.md).
  - **Repos:** git clones under `~/Work` (a `.git` folder up to five levels deep, which covers grouped folders such as `lemontech/axiom/axiom-iac`), found by their `origin` remote.
  - **Cards:** `<clone>/.claude/lemon/cards/*/state.json`, plus `usage.json` next to it.
  - **Review loops:** read through lemon's own `review-loop-status.sh --json`, which already knows when a loop is stale or has ended. lemon keeps a loop's status file for days after its PR merged, so each loop's PR state is also checked on GitHub (`gh pr view`, cached for 5 min). Loops whose PR is merged or closed are dropped.
  - **PRs:** `gh search prs --author @me` and `--review-requested @me`. A PR counts when its repo is cloned locally, and one of yours drops out after 30 days without an update.
  - **Plan limits:** `claude -p /usage --no-session-persistence --output-format json`. It makes no model call, costs nothing, and saves no session file.
- **Caching:** the slow sources (`gh` ~2 s each, `/usage` ~5 s) are cached for 60 to 120 s and refresh **in the background**. A run serves the last copy right away, so every poll takes about 0.2 s.
- **The plugin** (`streamdeck/`, Elgato SDK v3) runs `snapshot.sh` every 5 s, one run at a time. It draws each key and strip segment as an SVG and only sends an image when it changes.

## Setup

Requirements: macOS, a Stream Deck + with Stream Deck 7.1 or later, `jq`, `gh` (logged in), `git`, the `claude` CLI, `rsvg-convert` (only for screenshots), and Node.js to build.

```bash
cd streamdeck
npm install
npm run build
npx streamdeck link com.lvcasx1.lemon-deck.sdPlugin   # adds the plugin to Stream Deck
npx streamdeck dev                                     # developer mode, so restart works
npx streamdeck restart com.lvcasx1.lemon-deck
```

Then, in the Stream Deck app, drag the **lemon deck** actions onto the device: the four dials (Repo, Agents, PRs, Usage) left to right, and the eight keys.

Check the data without the device:

```bash
./snapshot.sh --pretty     # the JSON the plugin reads
./snapshot.sh --wait       # fetch expired sources now instead of in the background
./snapshot.sh --refresh    # ignore every cache
```

## Configuration

Copy `config.example.json` to `config.json`. Every field is optional:

| Field | Default | Meaning |
|---|---|---|
| `roots` | `["~/Work"]` | where to look for clones |
| `pr_scope` | `"local"` | `"local"`: only PRs of repos cloned under a root; `"all"`: every PR |
| `over_budget_pct` | `200` | the **Budget** threshold, in % over the baseline |
| `stalled_minutes` | `20` | a `working` loop with no update for this long is stalled |
| `stale_pr_days` | `30` | a PR of yours untouched for longer is left out |
| `ignore_repos` | `[]` | `owner/repo` slugs to hide |
| `scan_depth` | `5` | how deep under a root to look for a `.git` folder |
| `stuck_hours` | `24` | a card whose stage has not moved for this long is stuck (needs-human, merge and waiting are waits by design and never count) |

The plugin finds `snapshot.sh` through the real path of its folder. Set `LEMON_DECK_SNAPSHOT` to use another one.

## Development

| In `streamdeck/` | Does |
|---|---|
| `npm run watch` | rebuild and restart the plugin on every save |
| `npm run preview` | draw the deck from your **live** snapshot into `preview.png` (`REPO=1 PAGE=2` to pick a view) |
| `npm run screens` | regenerate the README screenshots from the demo snapshot |
| `npm run typecheck` | type-check |

| In the root | Does |
|---|---|
| `bash tests/test_snapshot.sh` | fixture test of `snapshot.sh` (fake `gh`, `claude` and loop reader) |

Code map:

- `snapshot.sh`: the data.
- `streamdeck/src/snapshot.ts`: the poller and the snapshot types.
- `streamdeck/src/views.ts`: snapshot plus the dial positions → what each key and segment shows. Pure functions, used by the plugin, `preview` and `screens`.
- `streamdeck/src/render.ts`: SVG drawing of keys (144×144) and segments (200×100).
- `streamdeck/src/actions/deck.ts`: the four dials and eight keys.

Plugin logs: `streamdeck/com.lvcasx1.lemon-deck.sdPlugin/logs/`. A failing snapshot is logged as `snapshot failed: …`.
