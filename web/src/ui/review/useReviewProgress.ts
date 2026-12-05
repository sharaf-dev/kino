"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { CheckProgress, ReviewClient, ReviewErrorResponse, ReviewScope, RevisionReceipt } from "../../review/contract";

type ProgressOptions = {
  scope: ReviewScope;
  initialProgress: CheckProgress;
  advanceChecks: ReviewClient["advanceChecks"];
  onRevisionChange: (receipt: RevisionReceipt) => void;
  enabled?: boolean;
  processRecompute?: boolean;
};

type PollState = {
  scopeKey: string;
  initialProgress: CheckProgress;
  progress: CheckProgress;
  error: ReviewErrorResponse["error"] | null;
};

const initialDelay = 350;
const maximumDelay = 5_000;

function hasRunnableWork(progress: CheckProgress, processRecompute: boolean) {
  return progress.items.some((item) => (processRecompute || item.kind !== "recompute")
    && (item.status === "queued" || item.status === "running"));
}

function pollingSignature(progress: CheckProgress) {
  return JSON.stringify([progress.revision, progress.items.map(({ jobId, status }) => [jobId, status])]);
}

export function useReviewProgress({
  scope, initialProgress, advanceChecks, onRevisionChange, enabled = true, processRecompute = false,
}: ProgressOptions) {
  const { companyId, period } = scope;
  const scopeKey = JSON.stringify([companyId, period]);
  const [latest, setLatest] = useState<PollState | null>(null);
  const requestAdvance = useEffectEvent((target: ReviewScope) => advanceChecks({
    scope: target, input: undefined, idempotencyKey: crypto.randomUUID(),
  }));
  const notifyRevision = useEffectEvent((revision: number) => onRevisionChange({ revision }));

  useEffect(() => {
    if (!enabled || !hasRunnableWork(initialProgress, processRecompute)) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let delay = initialDelay;
    let lastProgress = initialProgress;
    const poll = async () => {
      const result = await requestAdvance({ companyId, period }).catch(() => ({
        ok: false as const,
        error: { code: "SERVICE_UNAVAILABLE" as const, message: "Check progress is temporarily unavailable.", retry: true as const },
      }));
      if (stopped) return;
      if (!result.ok) {
        setLatest({ scopeKey, initialProgress, progress: lastProgress, error: result.error });
        if (result.error.code === "SIGN_IN_REQUIRED" || result.error.code === "MONTH_LOCKED"
          || result.error.code === "NOT_FOUND" || result.error.code === "ACCESS_DENIED") return;
        delay = Math.min(delay * 2, maximumDelay);
        timer = setTimeout(poll, delay);
        return;
      }

      const progress = result.data;
      const changed = pollingSignature(lastProgress) !== pollingSignature(progress);
      const priorRevision = lastProgress.revision;
      if (progress.revision >= priorRevision) {
        lastProgress = progress;
        setLatest({ scopeKey, initialProgress, progress, error: null });
        if (progress.revision > priorRevision) notifyRevision(progress.revision);
      }
      if (!hasRunnableWork(lastProgress, processRecompute)) return;
      delay = changed ? initialDelay : Math.min(delay * 2, maximumDelay);
      timer = setTimeout(poll, delay);
    };
    timer = setTimeout(poll, initialDelay);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [companyId, enabled, initialProgress, period, processRecompute, scopeKey]);

  if (latest?.scopeKey === scopeKey && latest.initialProgress === initialProgress) {
    return { progress: latest.progress, error: latest.error };
  }
  return { progress: initialProgress, error: null };
}
