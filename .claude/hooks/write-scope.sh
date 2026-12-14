#!/usr/bin/env bash
# PreToolUse guard for Write, Edit, MultiEdit, NotebookEdit and Bash. Each workflow agent may write
# only its own artifacts:
#
#   architect     orchestration/spec.md
#   reviewer      orchestration/reviews/<id>.json
#   orchestrator  orchestration/task-graph.json, orchestration/run.json (its project and goal)
#                 and orchestration/handoffs/<id>.md
#   implementer   files inside its own worktree (.claude/worktrees/<name>/), except the workflow's
#                 rules and records there: CLAUDE.md, .claude/, orchestration/ other than handoffs/
#
# Bash: a workflow agent runs .claude/hooks/message.sh only with the team's own message types, never
# the owner's (below), and may not write files with shell commands, so it can't get past the table
# above with sed -i, a redirect, cp and the like (acceptEdits approves several of these without a
# prompt). The only exception is the implementer's handoff:
#   cp orchestration/handoff-template.md orchestration/handoffs/<id>.md   (inside its worktree)
# This reads the command text, so it is a guard, not a boundary: code the agent runs (npm test runs
# its tests) can still write. `check-workflow --final` is the backstop: it fails a task whose
# worktree holds uncommitted changes or whose branch changes files outside owned_files.
#
# Any other session (no agent_type, or another agent) is not checked, so a person or a
# workflow-PR session can still edit these files. Owned_files inside the worktree are checked
# after the fact by `npm run check-workflow -- --final`.
#
# Exit 0: allowed. Exit 2: blocked; the reason on stderr goes back to the agent.

set -uo pipefail

input="$(cat)"
command -v jq >/dev/null 2>&1 || { echo "write-scope: blocked: jq is not installed" >&2; exit 2; }

agent="$(jq -r '.agent_type // empty' <<<"$input" 2>/dev/null)"
case "$agent" in
  architect|reviewer|orchestrator|implementer) ;;
  *) exit 0 ;;
esac

path="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input" 2>/dev/null)"
cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
project="${CLAUDE_PROJECT_DIR:-$cwd}"

if [[ "$(jq -r '.tool_name // empty' <<<"$input" 2>/dev/null)" == "Bash" ]]; then
  cmd="$(jq -r '.tool_input.command // empty' <<<"$input" 2>/dev/null)"
  # message.sh: an agent records only the team's own types. The owner's types (reply, direction,
  # stop_request) come only from the dashboard, and "delivered" only from the delivery hook, so no
  # agent can write a message that looks like it's from the owner (dashboard/MESSAGES.md). Checked
  # on the command with quotes and backslashes removed, so `mes""sage.sh` or `\message.sh` is
  # caught too, and any wildcard in a .claude/hooks path is refused. Reading the script with grep,
  # cat, sed and the like is allowed.
  plain="$(tr -d "\"'\\\\" <<<"$cmd")"
  if [[ "$plain" == *message.sh* || "$plain" =~ hooks/[^[:space:]]*[\*\?\[] ]]; then
    bad="$(perl -0777 -ne '
      my $s = $_;
      # Quoted text becomes Q, or QM when it names message.sh (checked per command below).
      $s =~ s/\x27([^\x27]*)\x27/index($1, "message.sh") >= 0 ? "QM" : "Q"/ge;
      $s =~ s/"((?:[^"\\]|\\.)*)"/(my $q = $1) =~ s{\\}{}g; index($q, "message.sh") >= 0 ? "QM" : "Q"/ge;
      if ($s =~ /hooks\/\S*[*?\[]/) { print "a wildcard"; exit }
      # A command that can run text (a shell, eval, exec, xargs, source, find -exec) gets no reading exception.
      my $runs = $s =~ /(?:^|[\s;&|(`])(?:bash|sh|zsh|dash|ksh|fish|eval|exec|xargs|source|\.)(?:\s|$)|-(?:exec|execdir|ok|okdir)\b/;
      my $n = 0;
      while ($s =~ /(?:^|[;&|(\n`]|\$\()([^;&|()\n`]*?)message\.sh([^\s;&|()`]*)[ \t]*([^\s;&|()`]*)/g) {
        $n++;
        my ($pre, $tail, $type) = ($1, $2, $3);
        # Reading the script (grep, cat, sed -n, ...) is not running it.
        next if !$runs && $pre =~ /^\s*(?:grep|egrep|fgrep|rg|cat|head|tail|wc|ls|sed|less|file|stat|diff)\s/;
        if ($pre !~ /^\s*(?:\.\/)?\.claude\/hooks\/$/ || $tail ne "" || $type !~ /^(?:notify|question|review_request|read|acted_on)$/) { print "message.sh $type"; exit }
      }
      # message.sh inside quotes is allowed only as an argument of a reading command, such as a grep
      # pattern, or as text in a team message.
      for my $seg (split /[;&|\n`]|\$\(|\(/, $s) {
        next if $seg !~ /QM/;
        next if $seg =~ /^\s*(?:\.\/)?\.claude\/hooks\/message\.sh[ \t]+(?:notify|question|review_request|read|acted_on)\s/;
        if ($runs || $seg !~ /^\s*(?:grep|egrep|fgrep|rg|cat|head|tail|wc|ls|sed|less|file|stat|diff)\s/) { print "a hidden message.sh"; exit }
        $n++;
      }
      print "a hidden message.sh" if $n == 0;
    ' <<<"$cmd")"
    if [[ -n "$bad" ]]; then
      echo "write-scope: blocked: the $agent may run .claude/hooks/message.sh only as that plain command, with notify, question, review_request, read or acted_on (found: $bad). The owner's messages come only from the dashboard." >&2
      exit 2
    fi
  fi
  command -v perl >/dev/null 2>&1 || { echo "write-scope: blocked: perl is not installed" >&2; exit 2; }
  # Drop heredoc bodies and quoted text (commit messages, grep patterns, sed scripts), then look
  # for anything that writes a file. Prints the first one found.
  found="$(perl -0777 -ne '
    my $s = $_;
    $s =~ s/<<-?[ \t]*([\x27"]?)(\w+)\1([^\n]*)\n(?:.*?\n)?[ \t]*\2[ \t]*(?=\n|\z)/<<H$3/gs;
    $s =~ s/\x27[^\x27]*\x27/Q/g;
    $s =~ s/"(?:[^"\\]|\\.)*"/Q/g;
    while ($s =~ /(?<![<>])\d*>>?\|?[ \t]*(?!&)([^\s;&|()<>]+)/g) {
      next if $1 eq "/dev/null";
      print "a redirect to $1"; exit;
    }
    if ($s =~ /(?:^|[;&|(\n`]|\$\(|\bxargs(?:\s+-\S+)*)\s*(?:sudo\s+|command\s+|env\s+)?(cp|mv|rm|rmdir|unlink|touch|ln|truncate|dd|install|mkdir|chmod|chown|tee|patch)(?![-.\w])/) { print "$1"; exit }
    if ($s =~ /\bgit\s+(?:-C\s+\S+\s+)?(rm|mv|apply|restore|checkout|clean|stash)\b/) { print "git $1"; exit }
    if ($s =~ /\bsed\b[^;&|\n]*?\s(?:-[a-zA-Z]*i|--in-place)/) { print "sed -i"; exit }
    if ($s =~ /\bperl\b[^;&|\n]*?\s-[a-zA-Z]*i/) { print "perl -i"; exit }
    if ($s =~ /\bfind\b[^;&|\n]*?\s-(delete|exec|execdir|ok|okdir|fprint0?|fprintf|fls)\b/) { print "find -$1"; exit }
  ' <<<"$cmd")"
  [[ -n "$found" ]] || exit 0

  # The implementer's one allowed copy: the handoff template to its handoff, in its worktree.
  if [[ "$agent" == "implementer" && "$found" == "cp" ]]; then
    wt="$project/.claude/worktrees/"
    if [[ "$cwd" == "$wt"* && "$cmd" =~ ^[[:space:]]*cp[[:space:]]+([^[:space:]\;\&\|\<\>]+)[[:space:]]+([^[:space:]\;\&\|\<\>]+)[[:space:]]*$ ]]; then
      src="${BASH_REMATCH[1]}"; dst="${BASH_REMATCH[2]}"
      name="${cwd#"$wt"}"; root="$wt${name%%/*}"
      [[ "$src" == /* ]] || src="$cwd/$src"
      [[ "$dst" == /* ]] || dst="$cwd/$dst"
      rest="${dst#"$root/orchestration/handoffs/"}"
      if [[ "$src" == "$root/orchestration/handoff-template.md" && "$rest" != "$dst" && "$rest" != */* && "$rest" == *.md && "$dst" != *"/../"* && "$dst" != *"/./"* ]]; then
        exit 0
      fi
    fi
  fi
  echo "write-scope: blocked: the $agent may not write files with shell commands (found: $found). Use Write or Edit, which this hook checks against the files you may write." >&2
  exit 2
fi

block() {
  echo "write-scope: blocked: the $agent may not write $path. $1" >&2
  exit 2
}

[[ -n "$path" ]] || block "No file path in the tool input."
[[ "$path" == /* ]] || path="$cwd/$path"
[[ "$path" != *"/../"* && "$path" != *"/./"* ]] || block "Use a plain absolute path."

o="$project/orchestration"
case "$agent" in
  architect)
    [[ "$path" == "$o/spec.md" ]] && exit 0
    block "It writes only $o/spec.md."
    ;;
  reviewer)
    rest="${path#"$o/reviews/"}"
    [[ "$rest" != "$path" && "$rest" != */* && "$rest" == *.json ]] && exit 0
    block "It writes only its review, $o/reviews/<task_id>.json."
    ;;
  orchestrator)
    [[ "$path" == "$o/task-graph.json" || "$path" == "$o/run.json" ]] && exit 0
    rest="${path#"$o/handoffs/"}"
    [[ "$rest" != "$path" && "$rest" != */* && "$rest" == *.md ]] && exit 0
    block "It writes only $o/task-graph.json, $o/run.json and $o/handoffs/<task_id>.md. Only the architect writes spec.md, and only the reviewer writes reviews."
    ;;
  implementer)
    wt="$project/.claude/worktrees/"
    [[ "$cwd" == "$wt"* ]] || block "It must run in its own worktree under $wt (start it with isolation: worktree)."
    name="${cwd#"$wt"}"
    root="$wt${name%%/*}"
    [[ "$path" == "$root/"* ]] || block "It writes only inside its worktree, $root."
    rel="${path#"$root/"}"
    case "$rel" in
      orchestration/handoffs/*.md) exit 0 ;;
      CLAUDE.md|.claude/*|orchestration/*) block "That file is part of the workflow's rules or records." ;;
    esac
    exit 0
    ;;
esac
