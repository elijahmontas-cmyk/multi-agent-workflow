// The common result type for every checker.

export interface Issue {
  /** File the problem is in, relative to the repo root. */
  file: string;
  /** Task id, criterion id or field the problem is about, if any. */
  where?: string;
  message: string;
}

export function formatIssue(issue: Issue): string {
  return issue.where ? `${issue.file} [${issue.where}]: ${issue.message}` : `${issue.file}: ${issue.message}`;
}
