"use client";

import { ReviewLanding } from "../../../src/ui/workspace/ReviewLanding";
import { useWorkspace } from "../../../src/ui/workspace/WorkspaceProvider";

export default function MonthEndReviewPage() {
  const { snapshot } = useWorkspace();
  return <ReviewLanding snapshot={snapshot} />;
}
