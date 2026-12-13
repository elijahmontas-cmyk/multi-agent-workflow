#!/usr/bin/env bash
# Starts and ends a run in orchestration/run.json, so every event, task and log can be tied to one
# run and one project. The event log (event-log.sh) reads this file.
#
#   run-record.sh start --source interactive|eval --project <project> [--goal <text>]
#   run-record.sh end
#   run-record.sh --hook          (SessionStart / SessionEnd hook; acts only for the orchestrator)
#
# run.json: {"run_id","project","goal","source","started_at","ended_at"}
#   run_id      <UTC yyyymmddThhmmssZ>-<6 hex>, made here
#   project     subscriber-website | content-marketing | audit, or "" until the orchestrator sets it
#   source      interactive | eval
#   ended_at    "" while the run is open
#
# start: if run.json holds an open run (no ended_at) from the same source, with the same project or
# none set yet, it is kept and resumed, so a resumed session stays in its run. An open run of
# another source or project is an error (exit 1): end it first. Otherwise a new run.json is
# written. It prints the run_id.
# end: sets ended_at on an open run. Nothing to do if there is none.
# --hook: for agent_type "orchestrator" only. On SessionStart, if no run is open, starts an
# interactive run with no project yet (the orchestrator sets project and goal); an open run is
# kept as it is. On SessionEnd, ends the open run. It never blocks (always exit 0).
#
# The project folder is $CLAUDE_PROJECT_DIR, else the hook input's cwd, else the current folder.

set -uo pipefail

if ! command -v jq >/dev/null 2>&1; then
  echo "run-record: jq is not installed" >&2
  [[ "${1:-}" == "--hook" ]] && exit 0
  exit 1
fi

PROJECTS="subscriber-website content-marketing audit"
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

dir="${CLAUDE_PROJECT_DIR:-$PWD}"
input=""
if [[ "${1:-}" == "--hook" ]]; then
  input="$(cat)"
  cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
  [[ -z "${CLAUDE_PROJECT_DIR:-}" && -n "$cwd" ]] && dir="$cwd"
fi
file="$dir/orchestration/run.json"

open_run() { [[ -f "$file" ]] && [[ "$(jq -r '.ended_at // "" | length' "$file" 2>/dev/null)" == "0" ]]; }

start() {
  local source="" project="" goal=""
  while (( $# > 0 )); do
    case "$1" in
      --source) source="${2:-}"; shift 2 ;;
      --project) project="${2:-}"; shift 2 ;;
      --goal) goal="${2:-}"; shift 2 ;;
      *) echo "run-record: unknown argument $1" >&2; return 1 ;;
    esac
  done
  [[ "$source" == interactive || "$source" == eval ]] || { echo "run-record: --source must be interactive or eval" >&2; return 1; }
  if [[ -n "$project" && " $PROJECTS " != *" $project "* ]]; then
    echo "run-record: --project must be one of: $PROJECTS" >&2; return 1
  fi
  if open_run; then
    local old_source old_project
    old_source="$(jq -r '.source // ""' "$file")"
    old_project="$(jq -r '.project // ""' "$file")"
    if [[ "$old_source" == "$source" && ( -z "$old_project" || -z "$project" || "$old_project" == "$project" ) ]]; then
      jq -r '.run_id' "$file"
      return 0
    fi
    echo "run-record: run $(jq -r '.run_id' "$file") ($old_source, project ${old_project:-unset}) is still open in $file. End it first: .claude/hooks/run-record.sh end" >&2
    return 1
  fi
  local id
  id="$(date -u +%Y%m%dT%H%M%SZ)-$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n')"
  mkdir -p "$dir/orchestration"
  jq -n --arg id "$id" --arg p "$project" --arg g "$goal" --arg s "$source" --arg t "$(now)" \
    '{run_id:$id, project:$p, goal:$g, source:$s, started_at:$t, ended_at:""}' >"$file.tmp" && mv "$file.tmp" "$file"
  echo "$id"
}

end() {
  open_run || return 0
  jq --arg t "$(now)" '.ended_at = $t' "$file" >"$file.tmp" && mv "$file.tmp" "$file"
}

case "${1:-}" in
  start) shift; start "$@" ;;
  end) end ;;
  --hook)
    [[ "$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null)" == "orchestrator" ]] || exit 0
    case "$(jq -r '.hook_event_name // empty' <<<"$input" 2>/dev/null)" in
      # An open run is kept: evals/run.sh opens the eval run before it starts the orchestrator.
      SessionStart) open_run || start --source interactive >/dev/null ;;
      SessionEnd) end ;;
    esac
    exit 0
    ;;
  *) echo "usage: run-record.sh start --source interactive|eval --project <project> [--goal <text>] | end | --hook" >&2; exit 1 ;;
esac
