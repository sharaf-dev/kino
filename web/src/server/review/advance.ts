import type { CheckProgress, CheckResult, ProofReader, StoredReviewScope } from "../../review/contract";
import { runProofExtraction } from "./extract-job";
import { maxOriginalMiB } from "./files";
import { claimNextReviewJob, type ReviewJobLease } from "./jobs";
import { prepareReviewRecompute, runReviewRecompute } from "./recompute";
import { readReviewCheckProgress } from "./snapshot";
import { runStatementParse } from "./statement-job";

type AdvanceOptions = {
  bucket?: R2Bucket;
  reader: ProofReader | ((companyName: string) => ProofReader);
  schedule: (task: () => Promise<void>) => void;
  recompute?: (lease: ReviewJobLease) => Promise<CheckResult>;
};

type ActiveProgress = { status: 200 | 202; progress: CheckProgress };

function pending(progress: CheckProgress, kind: "parse" | "extract" | "recompute") {
  return progress.items.some((item) => item.kind === kind && (item.status === "queued" || item.status === "running"));
}

export async function advanceReviewChecks(
  db: D1Database, scope: StoredReviewScope, options: AdvanceOptions,
): Promise<ActiveProgress> {
  let before = await readReviewCheckProgress(db, scope);
  if (before.provisional && !before.items.some(({ kind, status }) => kind === "recompute" && status !== "completed")
    && !pending(before, "parse") && !pending(before, "extract")) {
    await prepareReviewRecompute(db, scope, false).run();
    before = await readReviewCheckProgress(db, scope);
  }
  const work: (() => Promise<CheckResult>)[] = [];
  const activeBytes = maxOriginalMiB * 1024 * 1024;
  if (pending(before, "parse")) {
    const parsed = await claimNextReviewJob(db, scope, ["parse"], 60_000, { active: 1, activeBytes });
    if (parsed) work.push(() => runStatementParse(db, options.bucket, scope, parsed));
  } else if (pending(before, "extract")) {
    // Keep each active original within the same per-scope byte budget, even when another tab polls.
    for (let claimed = 0; claimed < 3; claimed++) {
      const file = await claimNextReviewJob(db, scope, ["extract"], 60_000, { active: 3, activeBytes });
      if (!file) break;
      work.push(() => runProofExtraction(db, options.bucket, scope, file, options.reader));
    }
  }

  const recompute = options.recompute ?? ((lease) => runReviewRecompute(db, scope, lease));
  if (!pending(before, "parse") && !pending(before, "extract") && pending(before, "recompute")) {
    const check = await claimNextReviewJob(db, scope, ["recompute"], 60_000, { active: 1, activeBytes });
    if (check) work.push(() => recompute(check));
  }

  // Read the leased state before background work can advance its revision.
  const progress = work.length ? await readReviewCheckProgress(db, scope) : before;
  if (work.length) {
    options.schedule(async () => {
      await Promise.allSettled(work.map((run) => run()));
    });
  }

  const advancing = work.length > 0 || pending(progress, "parse") || pending(progress, "extract")
    || pending(progress, "recompute");
  return { status: advancing ? 202 : 200, progress };
}
