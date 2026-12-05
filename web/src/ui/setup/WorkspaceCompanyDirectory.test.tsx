import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import CompanySetupPage from "../../../app/(workspace)/company-setup/page";
import type { WorkspaceClient } from "../../workspace/contract";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { WorkspaceProvider } from "../workspace/WorkspaceProvider";
import { WorkspaceShell } from "../workspace/WorkspaceShell";

vi.mock("next/navigation", () => ({ usePathname: () => "/company-setup" }));

const initial = makeSnapshot({
  selection: { companyId: "primary", period: "2026-12" },
  summary: { transactionCount: 3, supportingDocumentCount: 4 },
});
const meranti = makeSnapshot({
  selection: { companyId: "meranti", period: "2026-12" },
  summary: { transactionCount: 7, supportingDocumentCount: 8 },
});

function renderSetup(select: WorkspaceClient["select"]) {
  const client: WorkspaceClient = {
    read: vi.fn().mockResolvedValue({ ok: true, snapshot: initial }),
    create: vi.fn(),
    edit: vi.fn(),
    select,
  };
  render(
    <WorkspaceProvider initialSnapshot={initial} client={client}>
      <WorkspaceShell><CompanySetupPage /></WorkspaceShell>
    </WorkspaceProvider>,
  );
}

function panelFor(contact: string) {
  const panel = screen.getByText(contact, { selector: "summary small" }).closest("details");
  if (!panel) throw new Error(`Missing panel for ${contact}`);
  return panel;
}

test("switches through the directory and the sidebar while preserving the active editor and focus", async () => {
  const select = vi.fn<WorkspaceClient["select"]>()
    .mockResolvedValueOnce({ ok: true, snapshot: meranti })
    .mockResolvedValueOnce({ ok: true, snapshot: initial });
  renderSetup(select);
  const user = userEvent.setup();
  const panel = panelFor("Ms Lim");
  await user.click(within(panel).getByText("Meranti Services Sdn Bhd"));
  await user.tab();
  expect(within(panel).getByRole("button", { name: "Switch to company" })).toHaveFocus();
  await user.keyboard("{Enter}");

  expect(select).toHaveBeenNthCalledWith(1, "meranti");
  expect(panel.querySelector("summary")).toHaveFocus();
  expect(panelFor("Mr Tan")).not.toHaveAttribute("open");
  expect(within(panel).getByRole("textbox", { name: "Full name" })).toHaveValue("Ms Lim");
  expect(screen.getByRole("button", { name: "Add company" })).toBeVisible();

  const switcher = screen.getByRole("button", { name: "Switch company" });
  expect(switcher).toHaveAccessibleDescription("Meranti Services Sdn Bhd");
  await user.click(switcher);
  await user.type(screen.getByRole("searchbox"), "seng hin");
  await user.tab();
  await user.keyboard("{Enter}");
  expect(select).toHaveBeenNthCalledWith(2, "primary");
  expect(switcher).toHaveFocus();
  expect(switcher).toHaveAccessibleDescription("Seng Hin Trading Sdn Bhd");
  expect(screen.getByRole("link", { name: "Company setup", current: "page" })).toBeVisible();
});

test("a failed directory switch keeps the confirmed company and leaves retry available", async () => {
  const select = vi.fn<WorkspaceClient["select"]>()
    .mockResolvedValueOnce({ ok: false, error: { code: "WORKSPACE_UNAVAILABLE" } })
    .mockResolvedValueOnce({ ok: true, snapshot: meranti });
  renderSetup(select);
  const user = userEvent.setup();
  const panel = panelFor("Ms Lim");
  await user.click(within(panel).getByText("Meranti Services Sdn Bhd"));
  const directorySwitch = within(panel).getByRole("button", { name: "Switch to company" });
  await user.click(directorySwitch);

  const alert = screen.getByRole("alert");
  expect(alert).toHaveTextContent("Could not switch companies.");
  expect(directorySwitch).toHaveFocus();
  expect(panelFor("Mr Tan")).toHaveAttribute("open");
  expect(screen.getByRole("button", { name: "Switch company" })).toHaveAccessibleDescription("Seng Hin Trading Sdn Bhd");
  await user.click(within(alert).getByRole("button", { name: "Retry switch" }));
  expect(select).toHaveBeenNthCalledWith(2, "meranti");
  expect(screen.getByRole("button", { name: "Switch company" })).toHaveAccessibleDescription("Meranti Services Sdn Bhd");
});
