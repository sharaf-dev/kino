import type { ReactNode } from "react";

export type ProfileInput = {
  name: string;
  contactName: string;
  email: string | null;
  phone: string | null;
};

export type Company = ProfileInput & { id: string; version: number };
export type CreateCompanyInput = ProfileInput & { id: string };
export type EditCompanyInput = ProfileInput & { version: number };
export type SelectCompanyInput = { companyId: string };

export type WorkspaceData = {
  companies: Company[];
  selection: { companyId: string; period: string };
  summary: { transactionCount: number; supportingDocumentCount: number };
};

export type Snapshot = WorkspaceData & {
  accountant: { displayName: string };
};

export type FieldErrors = Partial<
  Record<keyof ProfileInput | "id" | "version" | "companyId", string>
>;

export type WorkspaceError =
  | { code: "INVALID_FIELDS"; fields: FieldErrors }
  | {
      code:
        | "BAD_REQUEST"
        | "UNSUPPORTED_MEDIA_TYPE"
        | "SIGN_IN_REQUIRED"
        | "ACCESS_DENIED"
        | "COMPANY_NOT_FOUND"
        | "STALE_PROFILE"
        | "WORKSPACE_UNAVAILABLE";
      fields?: never;
    };

export type WorkspaceErrorResponse = { error: WorkspaceError };
export type WorkspaceResult =
  | { ok: true; snapshot: Snapshot }
  | ({ ok: false } & WorkspaceErrorResponse);

export type StoreMutationResult<Code extends "COMPANY_NOT_FOUND" | "STALE_PROFILE"> =
  | { ok: true; snapshot: WorkspaceData }
  | { ok: false; error: { code: Code } };

/** Server-only persistence port. Pass the owner ID from verified Sites identity. */
export interface WorkspaceStore {
  read(ownerId: string): Promise<WorkspaceData>;
  create(ownerId: string, id: string, profile: ProfileInput): Promise<{
    snapshot: WorkspaceData;
    created: boolean;
  }>;
  edit(
    ownerId: string,
    id: string,
    version: number,
    profile: ProfileInput,
  ): Promise<StoreMutationResult<"COMPANY_NOT_FOUND" | "STALE_PROFILE">>;
  select(ownerId: string, companyId: string): Promise<StoreMutationResult<"COMPANY_NOT_FOUND">>;
}

export interface WorkspaceClient {
  read(): Promise<WorkspaceResult>;
  create(id: string, profile: ProfileInput): Promise<WorkspaceResult>;
  edit(id: string, version: number, profile: ProfileInput): Promise<WorkspaceResult>;
  select(companyId: string): Promise<WorkspaceResult>;
}

export type WorkspacePath = "/month-end-review" | "/company-setup";

export type SidebarProps = {
  snapshot: Pick<Snapshot, "accountant" | "companies" | "selection">;
  currentPath: WorkspacePath;
  select: WorkspaceClient["select"];
};

export type ReviewLandingProps = {
  snapshot: Pick<Snapshot, "companies" | "selection" | "summary">;
};

export type CompanyDirectoryProps = {
  snapshot: Pick<Snapshot, "companies" | "selection">;
  addControl?: ReactNode;
  renderEditor?: (company: Company) => ReactNode;
  renderSwitch?: (company: Company) => ReactNode;
};

export type AddCompanyProps = Pick<WorkspaceClient, "create">;
export type EditCompanyProps = Pick<WorkspaceClient, "edit" | "read"> & { company: Company };

export type WorkspaceProviderProps = {
  initialSnapshot: Snapshot;
  client?: WorkspaceClient;
  children: ReactNode;
};
