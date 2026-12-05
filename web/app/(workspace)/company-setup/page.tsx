"use client";

import { CompanyDirectory } from "../../../src/ui/setup/CompanyDirectory";
import { useWorkspace } from "../../../src/ui/workspace/WorkspaceProvider";

export default function CompanySetupPage() {
  const { snapshot } = useWorkspace();
  return <CompanyDirectory snapshot={snapshot} />;
}
