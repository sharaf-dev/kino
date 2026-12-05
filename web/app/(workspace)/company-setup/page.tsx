"use client";

import { WorkspaceCompanyDirectory } from "../../../src/ui/setup/CompanyDirectory";
import { AddCompany, EditCompany } from "../../../src/ui/setup/ProfileForms";
import { useWorkspace } from "../../../src/ui/workspace/WorkspaceProvider";

export default function CompanySetupPage() {
  const { actions } = useWorkspace();
  return (
    <WorkspaceCompanyDirectory
      addControl={<AddCompany create={actions.create} />}
      renderEditor={(company) => <EditCompany company={company} edit={actions.edit} read={actions.read} />}
    />
  );
}
