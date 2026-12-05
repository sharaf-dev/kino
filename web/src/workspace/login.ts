import type { WorkspacePath } from "./contract";

export function workspaceReturnTo(value: unknown): WorkspacePath {
  return value === "/company-setup" ? value : "/month-end-review";
}

export function loginPath(returnTo: unknown): string {
  return `/login?returnTo=${encodeURIComponent(workspaceReturnTo(returnTo))}`;
}
