import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Snapshot, WorkspaceClient, WorkspaceResult } from "../../workspace/contract";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { useWorkspace, WorkspaceProvider } from "./WorkspaceProvider";

const navigation = vi.hoisted(() => ({ pathname: "/month-end-review" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));

const initial = makeSnapshot();
const selected = makeSnapshot({
  selection: { companyId: "meranti", period: "2026-11" },
  summary: { transactionCount: 5, supportingDocumentCount: 6 },
});
const other = makeSnapshot({
  selection: { companyId: "bayu", period: "2026-11" },
  summary: { transactionCount: 7, supportingDocumentCount: 8 },
});
const profile = { name: "Demo Studio", contactName: "Jo Lee", email: null, phone: null };
const unavailable: WorkspaceResult = { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };

function success(snapshot: Snapshot): WorkspaceResult {
  return { ok: true, snapshot };
}

function deferred() {
  let resolve!: (result: WorkspaceResult) => void;
  const promise = new Promise<WorkspaceResult>((done) => { resolve = done; });
  return { promise, resolve };
}

function renderWorkspace(overrides: Partial<WorkspaceClient>) {
  const client: WorkspaceClient = {
    read: vi.fn(async () => success(initial)),
    create: vi.fn(async () => unavailable),
    edit: vi.fn(async () => unavailable),
    select: vi.fn(async () => unavailable),
    ...overrides,
  };
  let actions!: WorkspaceClient;
  function Consumer() {
    const { snapshot, actions: workspaceActions } = useWorkspace();
    actions = workspaceActions;
    return (
      <>
        <p>
          {snapshot.selection.companyId} {snapshot.summary.transactionCount}/{snapshot.summary.supportingDocumentCount}
        </p>
        <label>Draft <input defaultValue="" /></label>
        <button onClick={() => { void workspaceActions.select("meranti"); }}>Pick Meranti</button>
        <button onClick={() => { void workspaceActions.select("bayu"); }}>Switch to Bayu</button>
        <p>{snapshot.companies.map(({ id }) => id).join(", ")}</p>
      </>
    );
  }
  const workspace = () => (
    <WorkspaceProvider initialSnapshot={initial} client={client}>
      <Consumer />
    </WorkspaceProvider>
  );
  const view = render(workspace());
  return {
    actions,
    enter(pathname: string) {
      navigation.pathname = pathname;
      view.rerender(workspace());
    },
  };
}

beforeEach(() => { navigation.pathname = "/month-end-review"; });

describe("WorkspaceProvider", () => {
  it("serializes mutations and changes selection and counts in the same confirmed snapshot", async () => {
    const first = deferred();
    const second = deferred();
    const select = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { actions } = renderWorkspace({ select });

    const firstAction = actions.select("meranti");
    const secondAction = actions.select("bayu");
    await waitFor(() => expect(select).toHaveBeenCalledWith("meranti"));
    expect(select).toHaveBeenCalledTimes(1);
    expect(screen.getByText("primary 0/0")).toBeInTheDocument();

    await act(async () => {
      first.resolve(success(selected));
      await firstAction;
    });
    expect(select).toHaveBeenNthCalledWith(2, "bayu");
    expect(screen.getByText("meranti 5/6")).toBeInTheDocument();

    await act(async () => {
      second.resolve(success(other));
      await secondAction;
    });
    expect(screen.getByText("bayu 7/8")).toBeInTheDocument();
  });

  it("retains the confirmed snapshot after uncertainty and reads before retrying the same create ID", async () => {
    const refresh = deferred();
    const read = vi.fn().mockReturnValueOnce(refresh.promise);
    const create = vi.fn().mockResolvedValueOnce(unavailable).mockResolvedValueOnce(success(selected));
    const { actions } = renderWorkspace({ create, read });

    await act(async () => {
      expect(await actions.create("new-id", profile)).toEqual(unavailable);
    });
    expect(screen.getByText("primary 0/0")).toBeInTheDocument();

    const retry = actions.create("new-id", profile);
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(create).toHaveBeenCalledOnce();

    await act(async () => {
      refresh.resolve(success(initial));
      expect(await retry).toEqual(success(selected));
    });
    expect(create).toHaveBeenNthCalledWith(2, "new-id", profile);
    expect(screen.getByText("meranti 5/6")).toBeInTheDocument();
  });

  it("discards a delayed focus read after a save", async () => {
    const focusRead = deferred();
    const read = vi.fn().mockReturnValueOnce(focusRead.promise);
    const edit = vi.fn().mockResolvedValueOnce(success(selected));
    const { actions } = renderWorkspace({ edit, read });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());

    await act(async () => { await actions.edit("primary", 1, profile); });
    expect(screen.getByText("meranti 5/6")).toBeInTheDocument();
    await act(async () => { focusRead.resolve(success(initial)); });
    expect(screen.getByText("meranti 5/6")).toBeInTheDocument();
  });

  it("refreshes on navigation and honors the latest read without resetting mounted form state", async () => {
    const focusRead = deferred();
    const read = vi.fn().mockReturnValueOnce(focusRead.promise).mockResolvedValueOnce(success(other));
    const workspace = renderWorkspace({ read });
    fireEvent.change(screen.getByLabelText("Draft"), { target: { value: "Unsaved draft" } });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());

    workspace.enter("/company-setup");
    expect(await screen.findByText("bayu 7/8")).toBeInTheDocument();
    expect(screen.getByLabelText("Draft")).toHaveValue("Unsaved draft");

    await act(async () => { focusRead.resolve(success(selected)); });
    expect(screen.getByText("bayu 7/8")).toBeInTheDocument();
    expect(screen.getByLabelText("Draft")).toHaveValue("Unsaved draft");
  });

  it("offers a retry after a failed read", async () => {
    const read = vi.fn().mockResolvedValueOnce(unavailable).mockResolvedValueOnce(success(other));
    const { actions } = renderWorkspace({ read });

    await act(async () => { await actions.read(); });
    expect(screen.getByText("primary 0/0")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("bayu 7/8")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    { control: "Pick Meranti", companyId: "meranti", confirmed: selected, summary: "meranti 5/6" },
    { control: "Switch to Bayu", companyId: "bayu", confirmed: other, summary: "bayu 7/8" },
  ])("shares switch feedback and revalidates uncertain writes after $control", async ({ control, companyId, confirmed, summary }) => {
    const revalidation = deferred();
    const select = vi.fn().mockResolvedValueOnce(unavailable).mockResolvedValueOnce(success(confirmed));
    const read = vi.fn().mockReturnValueOnce(revalidation.promise);
    renderWorkspace({ select, read });

    fireEvent.click(screen.getByRole("button", { name: control }));
    const retry = await screen.findByRole("button", { name: "Retry switch" });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not switch companies");
    expect(screen.getByText("primary 0/0")).toBeInTheDocument();
    fireEvent.click(retry);
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(select).toHaveBeenCalledOnce();

    await act(async () => { revalidation.resolve(success(initial)); });
    expect(select).toHaveBeenNthCalledWith(2, companyId);
    expect(await screen.findByText(summary)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refreshes the directory and restores the server selection after a company is no longer available", async () => {
    const revalidation = deferred();
    const select = vi.fn().mockResolvedValueOnce({ ok: false, error: { code: "COMPANY_NOT_FOUND" } });
    const read = vi.fn().mockReturnValueOnce(revalidation.promise);
    const restored = { ...other, companies: other.companies.filter(({ id }) => id !== "meranti") };
    renderWorkspace({ select, read });

    fireEvent.click(screen.getByRole("button", { name: "Pick Meranti" }));
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    expect(screen.getByText("primary 0/0")).toBeInTheDocument();
    expect(screen.getByText("primary, meranti, bayu")).toBeInTheDocument();

    await act(async () => { revalidation.resolve(success(restored)); });
    expect(screen.getByText("bayu 7/8")).toBeInTheDocument();
    expect(screen.getByText("primary, bayu")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("That company is no longer available");
    expect(screen.queryByRole("button", { name: "Retry switch" })).toBeNull();
  });

  it("hides workspace data and blocks queued writes if authorization is denied", async () => {
    const select = vi.fn().mockResolvedValueOnce({ ok: false, error: { code: "ACCESS_DENIED" } });
    const { actions } = renderWorkspace({ select });

    await act(async () => {
      const result = await Promise.all([actions.select("bayu"), actions.select("meranti")]);
      expect(result).toEqual(Array(2).fill({ ok: false, error: { code: "ACCESS_DENIED" } }));
    });
    expect(select).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent("Access denied");
    expect(screen.queryByText("primary 0/0")).toBeNull();
  });
});

it("hides workspace content and links back to the current page when the session expires", async () => {
  navigation.pathname = "/company-setup";
  const { actions } = renderWorkspace({
    read: async () => ({ ok: false, error: { code: "SIGN_IN_REQUIRED" } }),
  });

  await act(async () => { await actions.read(); });

  expect(screen.queryByLabelText("Draft")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Sign in to Kino" })).toHaveAttribute(
    "href", "/login?returnTo=%2Fcompany-setup",
  );
});
