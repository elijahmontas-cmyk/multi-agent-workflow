// Usage: npm run check-workflow [-- <repo root>]
// Prints each problem in the orchestration artifacts and exits 1 if there are any.

import { formatIssue } from "./issues.ts";
import { checkWorkflow } from "./workflow.ts";

const root = process.argv[2] ?? process.cwd();
const report = checkWorkflow(root);

if (report.issues.length > 0) {
  for (const issue of report.issues) console.log(formatIssue(issue));
  console.log(`check-workflow: ${report.issues.length} problem(s)`);
  process.exitCode = 1;
} else {
  console.log(
    `check-workflow: ok (spec ${report.specStatus}, ${report.taskCount} task(s), ${report.reviewCount} review(s))`,
  );
}
