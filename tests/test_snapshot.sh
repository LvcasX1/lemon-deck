#!/usr/bin/env bash
# Fixture test for snapshot.sh: fake gh, claude, git clone and lemon loop reader.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
t="$(mktemp -d)"; trap 'rm -rf "$t"' EXIT
NOW=1796689102

# A clone with two cards: one needs me (over budget), one merge-ready with a failed gate.
repo="$t/work/org/app"
mkdir -p "$repo/.claude/lemon/cards/K-1" "$repo/.claude/lemon/cards/K-2" "$repo/.claude/lemon/cards/K-3"
git -C "$repo" init -q && git -C "$repo" remote add origin git@github.com:org/app.git
cat >"$repo/.claude/lemon/cards/K-1/state.json" <<'J'
{"card":"K-1","summary":"s1","stage":"needs-human","round":1,"round_limit":3,"agents":{"implement":"a1"},
 "timeline":[{"stage":"read","at":"2026-12-01T00:00:00Z"},{"stage":"needs-human","at":"2026-12-02T00:00:00Z"}],
 "needs_human":{"from":"implement","why":"pick an API"},"repos":{"app":{"pr":7,"gate":{"result":"PASS"}}}}
J
cat >"$repo/.claude/lemon/cards/K-1/usage.json" <<'J'
{"tokens":{"cost_usd":12.5},"baseline":{"delta_pct":350},"time":{"waiting":300,"wall":1000}}
J
cat >"$repo/.claude/lemon/cards/K-2/state.json" <<'J'
{"card":"K-2","stage":"merge","round":2,"agents":{},"timeline":[],"started":"2026-12-01T00:00:00Z",
 "repos":{"app":{"pr":8,"gate":{"result":"fail"}}}}
J

# A card whose stage has not moved for days: stuck.
cat >"$repo/.claude/lemon/cards/K-3/state.json" <<'J'
{"card":"K-3","stage":"implement","round":1,"agents":{"implement":"a3"},
 "timeline":[{"stage":"implement","at":"2026-12-01T00:00:00Z"}],"repos":{"app":{}}}
J

mkdir -p "$t/bin"
cat >"$t/bin/gh" <<J
#!/usr/bin/env bash
case "\$*" in
  "pr view 5 "*) echo '{"state":"MERGED"}' ;;
  "pr view "*) echo '{"state":"OPEN"}' ;;
  *--author*) echo '[{"repository":{"nameWithOwner":"org/app"},"number":7,"title":"mine","isDraft":false,"url":"u","updatedAt":"2026-12-07T00:00:00Z"},
                     {"repository":{"nameWithOwner":"org/app"},"number":1,"title":"old","isDraft":false,"url":"u","updatedAt":"2026-01-01T00:00:00Z"},
                     {"repository":{"nameWithOwner":"else/where"},"number":3,"title":"not local","isDraft":false,"url":"u","updatedAt":"2026-12-07T00:00:00Z"}]' ;;
  *--review-requested*) echo '[{"repository":{"nameWithOwner":"org/app"},"number":9,"title":"theirs","isDraft":false,"url":"u","updatedAt":"2026-12-07T00:00:00Z"}]' ;;
esac
J
cat >"$t/bin/claude" <<'J'
#!/usr/bin/env bash
jq -n '{result: "You are currently using your subscription\n\nCurrent session: 18% used · resets Dec 8 at 1:30am (America/Santiago)\nCurrent week (all models): 25% used · resets Dec 10 at 3pm (America/Santiago)\nCurrent week (Fable): 0% used · resets Dec 10 at 3pm (America/Santiago)\n\nWhat else"}'
J
cat >"$t/bin/loops" <<J
#!/usr/bin/env bash
echo '[{"repo":"org/app","pr":7,"mode":"fix","phase":"working","view":"working","age":2000,"phase_since":$((NOW-2000))},
       {"repo":"","pr":9,"mode":"comment","phase":"question","view":"question","age":10,"phase_since":$((NOW-10))},
       {"repo":"org/app","pr":5,"mode":"fix","phase":"question","view":"question","age":10,"phase_since":$((NOW-10))}]'
J
chmod +x "$t/bin/"*
echo "{\"roots\": [\"$t/work\"]}" >"$t/config.json"

out="$(PATH="$t/bin:$PATH" LEMON_DECK_CONFIG="$t/config.json" LEMON_DECK_CACHE="$t/cache" \
       LEMON_LOOP_STATUS="$t/bin/loops" LEMON_DECK_NOW=$NOW "$here/../snapshot.sh" --wait)"

fail=0
check() { # check DESCRIPTION JQ-EXPR (must be true)
  if jq -e "$2" >/dev/null <<<"$out"; then echo "ok   $1"; else echo "FAIL $1"; fail=1; fi
}
check "one repo, local only"            '[.repos[].slug] == ["org/app"]'
check "cards read"                      '[.repos[0].cards[].key] == ["K-1","K-2","K-3"]'
check "needs_human why"                 '.repos[0].cards[0].needs_human == "pick an API"'
check "usage joined"                    '.repos[0].cards[0].cost_usd == 12.5 and .repos[0].cards[0].delta_pct == 350'
check "gate FAIL normalized"            '.repos[0].cards[1].gate == "FAIL"'
check "since falls back to started"     '.repos[0].cards[1].since == "2026-12-01T00:00:00Z"'
check "stale PR dropped"                '[.repos[0].prs.mine[].number] == [7]'
check "reviewing PR"                    '[.repos[0].prs.reviewing[].number] == [9]'
check "repo-less loop matched by PR"    '[.repos[0].loops[].pr] == [7,9] and .unmatched_loops == []'
check "loop of a merged PR dropped"     '[.repos[0].loops[].pr] | index(5) == null'
check "old implement card stuck"        '[.repos[0].cards[] | select(.stuck) | .key] == ["K-3"]'
check "working loop past 20m stalled"   '.repos[0].loops[0].stalled == true'
check "limits parsed"                   '[.usage.limits[] | "\(.name)=\(.pct)"] == ["session=18","week=25","week_fable=0"]'
check "totals" '.totals == {needs_you: 2, merge_ready: 1, gate_fail: 1, stalled: 1, over_budget: 1, stuck: 1,
                            to_review: 1, agents: 3, waiting_pct: 30}'
exit $fail
