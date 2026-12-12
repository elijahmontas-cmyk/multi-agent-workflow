// Usage: npm run check-workflow [-- [--final] [--base <branch>] [<repo root>]]
// Prints each problem in the orchestration artifacts and exits 1 if there are any.
// --final also checks each completed task's branch and re-runs verify.sh in its worktree
// (see src/final.ts). The orchestrator's Stop hook runs it.

import { checkFinal } from "./final.ts";
import { formatIssue } from "./issues.ts";
import { checkWorkflow } from "./workflow.ts";

const args = process.argv.slice(2);
let final = false;
let base: string | undefined;
let root = process.cwd();
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--final") final = true;
  else if (a === "--base") base = args[++i];
  else root = a;
}

const report = final ? checkFinal(root, { base }) : checkWorkflow(root);
const label = final ? "check-workflow --final" : "check-workflow";

if (report.issues.length > 0) {
  for (const issue of report.issues) console.log(formatIssue(issue));
  console.log(`${label}: ${report.issues.length} problem(s)`);
  process.exitCode = 1;
} else {
  console.log(`${label}: ok (spec ${report.specStatus}, ${report.taskCount} task(s), ${report.reviewCount} review(s))`);
}
