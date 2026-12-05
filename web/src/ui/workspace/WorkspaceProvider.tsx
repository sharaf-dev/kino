"use client";

import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type {
  Snapshot,
  WorkspaceClient,
  WorkspaceProviderProps,
  WorkspaceResult,
} from "../../workspace/contract";
import { createWorkspaceClient } from "./client";

type AccessFailure = { code: "ACCESS_DENIED" } | { code: "SIGN_IN_REQUIRED"; signInPath: string };
type SelectionFailure = { code: "COMPANY_NOT_FOUND" } | { code: "SWITCH_FAILED"; companyId: string };
type WorkspaceContextValue = { snapshot: Snapshot; actions: WorkspaceClient };

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

async function request(operation: () => Promise<WorkspaceResult>): Promise<WorkspaceResult> {
  try {
    return await operation();
  } catch {
    return { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };
  }
}

export function WorkspaceProvider({ initialSnapshot, client, children }: WorkspaceProviderProps) {
  const transport = useMemo(() => client ?? createWorkspaceClient(), [client]);
  const pathname = usePathname();
  const previousPath = useRef(pathname);
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const confirmed = useRef(initialSnapshot);
  const [accessFailure, setAccessFailure] = useState<AccessFailure>();
  const blocked = useRef<AccessFailure | undefined>(undefined);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [selectionFailure, setSelectionFailure] = useState<SelectionFailure>();
  const selectionRevision = useRef(0);
  const needsRefresh = useRef(false);
  const readRevision = useRef(0);
  const mutationTail = useRef<Promise<void>>(Promise.resolve());

  const currentResult = useCallback((): WorkspaceResult => {
    const failure = blocked.current;
    return failure
      ? { ok: false, error: { code: failure.code } }
      : { ok: true, snapshot: confirmed.current };
  }, []);

  const applyResult = useCallback((result: WorkspaceResult) => {
    if (result.ok) {
      confirmed.current = result.snapshot;
      setSnapshot(result.snapshot);
      setRefreshFailed(false);
      needsRefresh.current = false;
      return;
    }

    if (result.error.code === "ACCESS_DENIED") {
      blocked.current = { code: "ACCESS_DENIED" };
      setAccessFailure(blocked.current);
    } else if (result.error.code === "SIGN_IN_REQUIRED") {
      const { pathname, search, hash } = window.location;
      const returnPath = pathname.startsWith("//") ? "/" : pathname + search + hash;
      blocked.current = {
        code: "SIGN_IN_REQUIRED",
        signInPath: `/signin-with-chatgpt?return_to=${encodeURIComponent(returnPath)}`,
      };
      setAccessFailure(blocked.current);
    }
  }, []);

  const finishRead = useCallback((result: WorkspaceResult) => {
    applyResult(result);
    setRefreshFailed(!result.ok && result.error.code === "WORKSPACE_UNAVAILABLE");
    return result;
  }, [applyResult]);

  const read = useCallback<WorkspaceClient["read"]>(async () => {
    const revision = ++readRevision.current;
    await mutationTail.current;
    if (blocked.current || revision !== readRevision.current) return currentResult();

    const result = await request(() => transport.read());
    if (revision !== readRevision.current) return currentResult();
    return finishRead(result);
  }, [currentResult, finishRead, transport]);

  const mutate = useCallback((operation: () => Promise<WorkspaceResult>): Promise<WorkspaceResult> => {
    ++readRevision.current;
    const pending = mutationTail.current.then(async () => {
      if (blocked.current) return currentResult();
      if (needsRefresh.current) {
        const refreshed = finishRead(await request(() => transport.read()));
        if (!refreshed.ok) return refreshed;
      }
      const result = await request(operation);
      applyResult(result);
      if (!result.ok && result.error.code === "WORKSPACE_UNAVAILABLE") {
        needsRefresh.current = true;
      } else if (!result.ok && result.error.code === "COMPANY_NOT_FOUND") {
        finishRead(await request(() => transport.read()));
      }
      return result;
    });
    mutationTail.current = pending.then(() => undefined, () => undefined);
    return pending;
  }, [applyResult, currentResult, finishRead, transport]);

  const select = useCallback<WorkspaceClient["select"]>(async (companyId) => {
    const revision = ++selectionRevision.current;
    setSelectionFailure(undefined);
    const result = await mutate(() => transport.select(companyId));
    if (revision === selectionRevision.current && !result.ok) {
      const { code } = result.error;
      if (code === "COMPANY_NOT_FOUND") {
        setSelectionFailure({ code });
      } else if (code !== "ACCESS_DENIED" && code !== "SIGN_IN_REQUIRED") {
        setSelectionFailure({ code: "SWITCH_FAILED", companyId });
      }
    }
    return result;
  }, [mutate, transport]);

  const actions = useMemo<WorkspaceClient>(() => ({
    read,
    create: (id, profile) => mutate(() => transport.create(id, profile)),
    edit: (id, version, profile) => mutate(() => transport.edit(id, version, profile)),
    select,
  }), [mutate, read, select, transport]);

  useEffect(() => {
    // The server snapshot already covers the first page.
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    void read();
  }, [pathname, read]);

  useEffect(() => {
    const handleFocus = () => { void read(); };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [read]);

  useEffect(() => {
    if (accessFailure?.code === "SIGN_IN_REQUIRED") {
      window.location.assign(accessFailure.signInPath);
    }
  }, [accessFailure]);

  if (accessFailure?.code === "ACCESS_DENIED") {
    return <main role="alert">Access denied. This workspace is restricted to the designated accountant.</main>;
  }
  if (accessFailure?.code === "SIGN_IN_REQUIRED") {
    return <main><a href={accessFailure.signInPath}>Sign in with ChatGPT</a></main>;
  }

  return (
    <WorkspaceContext.Provider value={{ snapshot, actions }}>
      {refreshFailed && (
        <p role="alert">
          Could not refresh the workspace.{" "}
          <button type="button" onClick={() => { void read(); }}>Retry</button>
        </p>
      )}
      {selectionFailure?.code === "COMPANY_NOT_FOUND" && (
        <p role="alert">That company is no longer available. Choose another company.</p>
      )}
      {selectionFailure?.code === "SWITCH_FAILED" && (
        <p role="alert">
          Could not switch companies.{" "}
          <button type="button" onClick={() => { void select(selectionFailure.companyId); }}>Retry switch</button>
        </p>
      )}
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error("useWorkspace must be used inside WorkspaceProvider.");
  return workspace;
}
