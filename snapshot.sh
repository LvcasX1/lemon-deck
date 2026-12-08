#!/usr/bin/env bash
# lemon-deck snapshot: one JSON document with my lemon factory cards, review
# loops, open PRs and plan limits, for the Stream Deck+ plugin. Reads only:
# it never changes a card, a loop, a PR or git. See docs/spec.md.
#
# Usage: snapshot.sh [--pretty] [--wait] [--refresh]
#   --pretty   indent the JSON
#   --wait     fetch an expired or missing source now instead of in the background
#   --refresh  ignore the caches (clones, PRs, usage) and fetch everything now
#
# Environment (tests and overrides):
#   LEMON_DECK_CONFIG   config file (default: config.json next to this script)
#   LEMON_DECK_CACHE    cache dir (default: ~/.cache/lemon-deck)
#   LEMON_LOOP_STATUS   lemon's review-loop-status.sh (default: newest installed copy)
#   LEMON_DECK_NOW      epoch seconds to use as "now"
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
config="${LEMON_DECK_CONFIG:-$here/config.json}"
cache="${LEMON_DECK_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/lemon-deck}"
now="${LEMON_DECK_NOW:-$(date +%s)}"
pretty=false refresh=false wait=false
for a in "$@"; do
  case "$a" in
    --pretty) pretty=true ;;
    --refresh) refresh=true ;;
    --wait) wait=true ;;
    *) echo "usage: snapshot.sh [--pretty] [--wait] [--refresh]" >&2; exit 2 ;;
  esac
done
mkdir -p "$cache"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

cfg() { if [[ -f $config ]]; then jq -c "$1" "$config"; else jq -nc "null | $1"; fi; }
roots="$(cfg '.roots // ["~/Work"]')"
pr_scope="$(cfg '.pr_scope // "local"' | tr -d '"')"
over_budget="$(cfg '.over_budget_pct // 200')"
stalled_min="$(cfg '.stalled_minutes // 20')"
ignore="$(cfg '.ignore_repos // []')"
stale_days="$(cfg '.stale_pr_days // 30')"
scan_depth="$(cfg '.scan_depth // 5')"
stuck_hours="$(cfg '.stuck_hours // 24')"

file_mtime() { stat -f %m "$1" 2>/dev/null || stat -c %Y "$1" 2>/dev/null || echo 0; }

# cached NAME TTL FALLBACK CMD...: CMD's stdout, kept TTL seconds in the cache.
# Never waits on a slow source (gh, /usage) unless --wait or --refresh: an
# expired or missing copy starts one refresh in the background and the run
# serves the last good copy, or FALLBACK when there is none yet.
cached() {
  local name=$1 ttl=$2 fallback=$3 f="$cache/$1"
  shift 3
  if [[ $refresh == false && -s $f ]] && (( now - $(file_mtime "$f") < ttl )); then
    cat "$f"; return
  fi
  if [[ $wait == true || $refresh == true ]]; then
    fetch "$f" "$@" || true
  else
    # One refresher per source: a lock older than 5 min is a dead one.
    if [[ -d $f.lock ]] && (( now - $(file_mtime "$f.lock") > 300 )); then rmdir "$f.lock" 2>/dev/null || true; fi
    if mkdir "$f.lock" 2>/dev/null; then
      ( fetch "$f" "$@"; rmdir "$f.lock" ) >/dev/null 2>&1 </dev/null &
      disown 2>/dev/null || true
    fi
  fi
  if [[ -s $f ]]; then cat "$f"; else printf '%s\n' "$fallback"; fi
}

# fetch FILE CMD...: replace FILE with CMD's stdout when CMD succeeds with output.
fetch() {
  local f=$1
  shift
  if "$@" >"$f.new.$$" 2>"$f.err" && [[ -s $f.new.$$ ]]; then
    mv -f "$f.new.$$" "$f"
  else
    rm -f "$f.new.$$"
    return 1
  fi
}

# Local clones: [{slug, path}]. Worktrees and vendored repos are skipped.
find_clones() {
  local root dir url slug
  while read -r root; do
    root="${root/#\~/$HOME}"
    [[ -d $root ]] || continue
    while read -r dir; do
      dir="${dir%/.git}"
      url="$(git -C "$dir" remote get-url origin 2>/dev/null)" || continue
      url="${url%.git}"
      slug="$(awk -F'[/:]' '{print $(NF-1) "/" $NF}' <<<"$url")"
      jq -nc --arg slug "$slug" --arg path "$dir" '{slug: $slug, path: $path}'
    done < <(find "$root" -maxdepth "$scan_depth" -name .git -type d \
               -not -path '*/.worktrees/*' -not -path '*/node_modules/*' 2>/dev/null)
  done < <(jq -r '.[]' <<<"$roots")
}
clones_json() { find_clones | jq -sc .; }

# Active factory cards of every clone, each with its repo slug.
cards_json() {
  local slug path f u
  while IFS=$'\t' read -r slug path; do
    for f in "$path"/.claude/lemon/cards/*/state.json; do
      [[ -f $f ]] || continue
      u="$(dirname "$f")/usage.json"
      [[ -f $u ]] || u=/dev/null
      jq -c --arg slug "$slug" --slurpfile u "$u" --argjson now "$now" --argjson stuck "$stuck_hours" '
        ($u[0] // {}) as $usage
        | [(.repos // {})[]] as $repos
        | {
            slug: $slug,
            key: .card,
            summary: (.summary // null),
            stage: .stage,
            round: (.round // 0),
            round_limit: (.round_limit // null),
            agents: ((.agents // {}) | keys),
            since: (((.timeline // []) | last | .at?) // .started),
            needs_human: (.needs_human.why? // null),
            waiting: (.waiting // null),
            pr: ([$repos[].pr | select(. != null)] | first // null),
            gate: ([$repos[].gate.result? | select(. != null) | ascii_upcase] as $g
                   | if ($g | length) == 0 then null
                     elif all($g[]; . == "PASS") then "PASS" else "FAIL" end),
            cost_usd: ($usage.tokens.cost_usd // null),
            delta_pct: ($usage.baseline.delta_pct // null),
            waiting_s: ($usage.time.waiting // null),
            wall_s: ($usage.time.wall // null)
          }
        # A card whose stage has not moved for stuck_hours, and is not waiting on a person by design.
        | .stuck = ((.since | fromdateiso8601? // null) as $t
                    | $t != null and ($now - $t) > $stuck * 3600
                      and (.stage | IN("needs-human", "merge", "waiting") | not))' "$f" 2>/dev/null || true
    done
  done < <(jq -r '.[] | [.slug, .path] | @tsv' "$tmp/clones.json")
}

# Running review loops, through lemon's own reader (it knows stale and ended).
loops_json() {
  local s="${LEMON_LOOP_STATUS:-}"
  if [[ -z $s ]]; then
    # The highest released version (the cache also holds git-sha folders).
    s="$(find "$HOME/.claude/plugins/cache/lemontech/lemon" -mindepth 1 -maxdepth 1 -type d 2>/dev/null \
           | grep -E '/[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -1)"
    [[ -n $s ]] && s="$s/bin/review-loop-status.sh"
  fi
  [[ -n $s && -x $s ]] || { echo '[]'; return; }
  "$s" --json 2>/dev/null || echo '[]'
}

prs_mine() {
  gh search prs --author @me --state open --limit 100 \
    --json repository,number,title,isDraft,url,updatedAt
}
prs_review() {
  gh search prs --review-requested @me --state open --limit 100 \
    --json repository,number,title,isDraft,url,updatedAt
}

# Plan limits from /usage: no model call, nothing saved to disk.
usage_json() {
  claude -p /usage --no-session-persistence --output-format json \
  | jq -c --argjson now "$now" '
      .result | split("\n")
      | map(capture("^Current (?<label>.+): (?<pct>[0-9]+)% used · resets (?<resets>.+?)(?: \\((?<tz>[^)]+)\\))?$")?)
      | map({
          name: (.label | if . == "session" then "session"
                          elif . == "week (all models)" then "week"
                          else (ascii_downcase | gsub("[^a-z0-9]+"; "_") | ltrimstr("_") | rtrimstr("_")) end),
          label, pct: (.pct | tonumber), resets, tz
        })
      | if length == 0 then error("no limits in /usage output") else {fetched_at: $now, limits: .} end'
}

cached clones.json 600 '[]' clones_json >"$tmp/clones.json"
cards_json | jq -sc . >"$tmp/cards.json"
loops_json >"$tmp/loops.json"
jq -e 'type == "array"' "$tmp/loops.json" >/dev/null 2>&1 || echo '[]' >"$tmp/loops.json"

# The state of each loop's PR: lemon keeps a loop's status file for days after
# its PR merged or closed, and such a loop must not ask for me.
pr_state() { gh pr view "$2" -R "$1" --json state; }
mkdir -p "$cache/pr-state"
: >"$tmp/prstates.jsonl"
while IFS=$'\t' read -r slug pr; do
  st="$(cached "pr-state/${slug//\//__}__$pr.json" 300 'null' pr_state "$slug" "$pr")"
  jq -nc --arg k "$slug#$pr" --argjson v "${st:-null}" '{($k): ($v.state? // null)}' >>"$tmp/prstates.jsonl" 2>/dev/null || true
done < <(jq -r '.[] | select((.repo // "") != "") | [.repo, .pr] | @tsv' "$tmp/loops.json")
jq -s 'add // {}' "$tmp/prstates.jsonl" >"$tmp/prstates.json"
cached prs-mine.json 60 '[]' prs_mine >"$tmp/mine.json"
cached prs-review.json 60 '[]' prs_review >"$tmp/review.json"
cached usage.json 120 'null' usage_json >"$tmp/usage.json"

jq -n \
  --argjson now "$now" --arg scope "$pr_scope" \
  --argjson over "$over_budget" --argjson stalled "$stalled_min" --argjson ignore "$ignore" --argjson stale_days "$stale_days" \
  --slurpfile clones "$tmp/clones.json" --slurpfile cards "$tmp/cards.json" \
  --slurpfile loops "$tmp/loops.json" --slurpfile mine "$tmp/mine.json" \
  --slurpfile review "$tmp/review.json" --slurpfile usage "$tmp/usage.json" \
  --slurpfile prstates "$tmp/prstates.json" '
  def pr: {slug: .repository.nameWithOwner, number, title, draft: (.isDraft // false), url, updated_at: .updatedAt};
  ($clones[0]) as $clones
  | ([$clones[].slug]) as $local
  | ($cards[0]) as $cards
  | ([$mine[0][] | pr]) as $mine
  | ([$review[0][] | pr]) as $review
  | (if $scope == "all" then $mine else [$mine[] | select(.slug as $s | any($local[]; . == $s))] end) as $mine
  | (if $scope == "all" then $review else [$review[] | select(.slug as $s | any($local[]; . == $s))] end) as $review
  # A PR of mine untouched for stale_pr_days is parked, not work in flight.
  | [$mine[] | select(($now - (.updated_at | fromdateiso8601? // $now)) <= $stale_days * 86400)] as $mine
  # A loop file of an older lemon has no repo: find it by PR number among my PRs.
  | ($loops[0] | map(
      . as $l
      | (if (.repo // "") != "" then .repo
         else ([$mine[], $review[] | select(.number == $l.pr) | .slug] | unique) as $m
              | if ($m | length) == 1 then $m[0] else null end end) as $slug
      | {slug: $slug, pr, mode, view: (.view // .phase), phase: .phase, round: (.round // null),
         watching: (.watching // false), age: (.age // null),
         phase_age: (if .phase_since then $now - .phase_since else null end),
         pr_state: (if $slug then $prstates[0]["\($slug)#\($l.pr)"] else null end)}
      | select(.pr_state | IN("MERGED", "CLOSED") | not)
      | .stalled = (.view == "stale" or (.view == "working" and (.age // 0) > $stalled * 60))
    )) as $loops
  | ([$cards[].slug, ($loops[] | .slug | select(. != null)), $mine[].slug, $review[].slug]
     | unique | map(select(. as $s | any($ignore[]; . == $s) | not))) as $slugs
  | [ $slugs[] as $s | {
        slug: $s,
        path: ([$clones[] | select(.slug == $s) | .path] | first // null),
        cards: [$cards[] | select(.slug == $s) | del(.slug)],
        loops: [$loops[] | select(.slug == $s) | del(.slug)],
        prs: {mine: [$mine[] | select(.slug == $s) | del(.slug)],
              reviewing: [$review[] | select(.slug == $s) | del(.slug)]}
      } ]
    # The repos that need me first, then the busiest.
    | sort_by(-(([.cards[] | select(.stage | IN("needs-human", "merge"))] | length) * 100
                + ([.loops[] | select(.view == "question" or .stalled)] | length) * 100
                + (.prs.reviewing | length) * 10
                + (.cards | length) + (.loops | length) + (.prs.mine | length)), .slug)
    as $repos
  | ([$cards[] | select(.wall_s != null and .wall_s > 0)]) as $timed
  | {
      generated_at: $now,
      usage: $usage[0],
      repos: $repos,
      unmatched_loops: [$loops[] | select(.slug == null) | del(.slug)],
      totals: {
        needs_you: (([$cards[] | select(.stage == "needs-human")] | length)
                   + ([$loops[] | select(.view == "question")] | length)),
        merge_ready: ([$cards[] | select(.stage == "merge")] | length),
        gate_fail: ([$cards[] | select(.gate == "FAIL")] | length),
        stalled: ([$loops[] | select(.stalled)] | length),
        over_budget: ([$cards[] | select((.delta_pct // 0) > $over)] | length),
        stuck: ([$cards[] | select(.stuck)] | length),
        to_review: ($review | length),
        # Recorded agent ids stay after their run: count only cards whose stage runs an agent.
        agents: (([$cards[] | select(.stage | IN("spec", "implement", "gate", "internal-review", "in-review")) | .agents[]] | length)
                + ([$loops[] | select(.view | IN("approved", "closed", "error") | not)] | length)),
        waiting_pct: (if ($timed | length) == 0 then null
                      else (([$timed[].waiting_s // 0] | add) * 100 / ([$timed[].wall_s] | add) | floor) end)
      }
    }' | if [[ $pretty == true ]]; then jq .; else jq -c .; fi
