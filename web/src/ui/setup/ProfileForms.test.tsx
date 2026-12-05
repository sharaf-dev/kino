import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { WorkspaceClient, WorkspaceResult } from "../../workspace/contract";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { AddCompany, EditCompany } from "./ProfileForms";

const snapshot = makeSnapshot();
const company = snapshot.companies[0];
const success: WorkspaceResult = { ok: true, snapshot };
const unavailable: WorkspaceResult = { ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } };

describe("AddCompany", () => {
  it("opens by keyboard, discards drafts on Escape or Cancel, and restores focus", async () => {
    const user = userEvent.setup();
    const create = vi.fn<WorkspaceClient["create"]>();
    render(<AddCompany create={create} />);
    const trigger = screen.getByRole("button", { name: "Add company" });

    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}");
    let dialog = screen.getByRole("dialog", { name: "Add company" });
    expect(dialog).toHaveAccessibleDescription("Details are saved to this workspace.");
    const name = within(dialog).getByRole("textbox", { name: "Company name" });
    expect(name).toHaveFocus();
    await user.type(name, "Unsaved");
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());

    await user.keyboard("{Enter}");
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Company name" })).toHaveValue("");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
  });

  it("associates field errors and focuses the first invalid field while retaining input", async () => {
    const user = userEvent.setup();
    const create = vi.fn<WorkspaceClient["create"]>();
    render(<AddCompany create={create} />);
    await user.click(screen.getByRole("button", { name: "Add company" }));
    const dialog = within(screen.getByRole("dialog"));
    const name = dialog.getByRole("textbox", { name: "Company name" });
    const contact = dialog.getByRole("textbox", { name: "Full name" });
    const email = dialog.getByRole("textbox", { name: "Email" });

    await user.type(name, "  ");
    await user.type(contact, "Jo Lee");
    await user.type(email, "broken");
    await user.click(dialog.getByRole("button", { name: "Add company" }));

    expect(name).toHaveAccessibleDescription("Enter a company name.");
    expect(email).toHaveAccessibleDescription("Enter one valid email address.");
    expect(name).toHaveFocus();
    expect(contact).toHaveValue("Jo Lee");
    expect(create).not.toHaveBeenCalled();
  });

  it("reuses the creation ID after failure, normalizes blanks, and announces only confirmed additions", async () => {
    const user = userEvent.setup();
    let resolveRetry!: (result: WorkspaceResult) => void;
    const create = vi.fn<WorkspaceClient["create"]>()
      .mockResolvedValueOnce(unavailable)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRetry = resolve; }));
    render(<AddCompany create={create} />);

    await user.click(screen.getByRole("button", { name: "Add company" }));
    const dialog = within(screen.getByRole("dialog"));
    const name = dialog.getByRole("textbox", { name: "Company name" });
    await user.type(name, " Demo Studio ");
    await user.type(dialog.getByRole("textbox", { name: "Full name" }), "Jo Lee");
    await user.type(dialog.getByRole("textbox", { name: "Phone number" }), "  ");
    await user.click(dialog.getByRole("button", { name: "Add company" }));

    expect(await dialog.findByRole("alert")).toHaveTextContent("The save could not be confirmed.");
    expect(name).toHaveValue(" Demo Studio ");
    expect(screen.queryByText("Company added.")).not.toBeInTheDocument();

    await user.click(dialog.getByRole("button", { name: "Add company" }));
    expect(dialog.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.queryByText("Company added.")).not.toBeInTheDocument();
    const [firstId] = create.mock.calls[0];
    expect(firstId).toMatch(/^[a-f0-9-]{36}$/);
    for (const call of create.mock.calls) {
      expect(call).toEqual([firstId, {
        name: "Demo Studio", contactName: "Jo Lee", email: null, phone: null,
      }]);
    }
    expect(create).toHaveBeenCalledTimes(2);

    await act(async () => resolveRetry(success));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Company added.");
  });
});

describe("EditCompany", () => {
  it("submits the current version, focuses server field errors, and announces successful saves", async () => {
    const user = userEvent.setup();
    const savedCompany = { ...company, name: "Renamed Demo", version: 2 };
    const edit = vi.fn<WorkspaceClient["edit"]>()
      .mockResolvedValueOnce({ ok: false, error: { code: "INVALID_FIELDS", fields: { email: "Check this email." } } })
      .mockResolvedValueOnce({ ok: true, snapshot: makeSnapshot({ companies: [savedCompany] }) });
    render(<EditCompany company={company} edit={edit} read={vi.fn()} />);
    expect(screen.getByText("Details are saved to this workspace.")).toBeVisible();

    const name = screen.getByRole("textbox", { name: "Company name" });
    const email = screen.getByRole("textbox", { name: "Email" });
    await user.clear(name);
    await user.type(name, "Renamed Demo");
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(email).toHaveAccessibleDescription("Check this email.");
    expect(email).toHaveFocus();
    expect(name).toHaveValue("Renamed Demo");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(edit).toHaveBeenNthCalledWith(1, company.id, 1, {
      name: "Renamed Demo", contactName: company.contactName, email: null, phone: null,
    });

    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(screen.getByRole("status")).toHaveTextContent("Details saved.");
    expect(name).toHaveValue("Renamed Demo");
  });

  it("keeps a stale draft across refresh and loads the latest profile only after a successful reload", async () => {
    const user = userEvent.setup();
    const remote = { ...company, name: "Remote name", version: 2 };
    const latest = { ...remote, name: "Latest name", version: 3 };
    const edit = vi.fn<WorkspaceClient["edit"]>().mockResolvedValue({ ok: false, error: { code: "STALE_PROFILE" } });
    const read = vi.fn<WorkspaceClient["read"]>()
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce({ ok: true, snapshot: makeSnapshot({ companies: [latest] }) });
    const { rerender } = render(<EditCompany company={company} edit={edit} read={read} />);
    const name = screen.getByRole("textbox", { name: "Company name" });
    await user.clear(name);
    await user.type(name, "My draft");
    await user.click(screen.getByRole("button", { name: "Save details" }));

    expect(edit).toHaveBeenCalledExactlyOnceWith(company.id, 1, expect.objectContaining({ name: "My draft" }));
    rerender(<EditCompany company={remote} edit={edit} read={read} />);
    expect(name).toHaveValue("My draft");
    expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Reload latest profile" }));
    expect(screen.getByText("The latest profile could not be loaded. Try again.")).toBeVisible();
    expect(name).toHaveValue("My draft");
    await user.click(screen.getByRole("button", { name: "Reload latest profile" }));

    expect(name).toHaveValue("Latest name");
    expect(screen.getByRole("status")).toHaveTextContent("Latest profile loaded.");
    expect(screen.getByRole("button", { name: "Save details" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(edit).toHaveBeenNthCalledWith(2, company.id, 3, expect.objectContaining({ name: "Latest name" }));
  });
});
