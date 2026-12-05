import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { WorkspaceClient } from "../../workspace/contract";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { Sidebar } from "./Sidebar";

const snapshot = makeSnapshot();

function renderSidebar() {
  const select = vi.fn<WorkspaceClient["select"]>().mockResolvedValue({ ok: true, snapshot });
  const view = render(<Sidebar currentPath="/month-end-review" select={select} snapshot={snapshot} />);
  return { ...view, select };
}

test("shows the workspace identity, current route and active company", () => {
  renderSidebar();

  expect(screen.getByText("Synthetic demo data")).toBeVisible();
  expect(screen.getByText("Demo Accountant")).toBeVisible();
  expect(screen.getByText("Accountant")).toBeVisible();
  const logoutForm = screen.getByRole("button", { name: "Sign out" }).closest("form");
  expect(logoutForm).toHaveAttribute("action", "/api/auth/logout");
  expect(logoutForm).toHaveAttribute("method", "post");
  const switcher = screen.getByRole("button", { name: "Switch company" });
  expect(switcher).toHaveAccessibleDescription("Seng Hin Trading Sdn Bhd");
  expect(within(switcher).getByText("SH")).toBeVisible();
  expect(screen.getByRole("link", { name: "Month-end review", current: "page" })).toHaveAttribute("href", "/month-end-review");
  expect(screen.getByRole("link", { name: "Company setup" })).not.toHaveAttribute("aria-current");
});

test("filters by partial name, keeps Manage companies visible and restores focus on Escape", async () => {
  renderSidebar();
  const user = userEvent.setup();
  const switcher = screen.getByRole("button", { name: "Switch company" });
  await user.click(switcher);

  const search = screen.getByRole("searchbox", { name: "Find a company" });
  expect(search).toHaveFocus();
  const active = screen.getByRole("button", { name: "Seng Hin Trading Sdn Bhd", pressed: true });
  expect(active.querySelector("svg")).toBeVisible();
  expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(2);
  await user.type(search, "RaNT");
  expect(screen.getByRole("button", { name: "Meranti Services Sdn Bhd" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Bayu Retail Sdn Bhd" })).not.toBeInTheDocument();
  await user.type(search, " nowhere");
  expect(screen.getByRole("status")).toHaveTextContent("No companies found");
  expect(screen.getByRole("link", { name: "Manage companies" })).toHaveAttribute("href", "/company-setup");
  await user.keyboard("{Escape}");
  expect(switcher).toHaveFocus();
  expect(switcher).toHaveAttribute("aria-expanded", "false");
});

test("Tab and Enter select a company by ID and confirmed props set the visible selection", async () => {
  const { select, rerender } = renderSidebar();
  const user = userEvent.setup();
  await user.tab();
  await user.keyboard("{Enter}");
  await user.type(screen.getByRole("searchbox"), "bayu");
  await user.tab();
  expect(screen.getByRole("button", { name: "Bayu Retail Sdn Bhd" })).toHaveFocus();
  await user.keyboard("{Enter}");

  expect(select).toHaveBeenCalledExactlyOnceWith("bayu");
  const switcher = screen.getByRole("button", { name: "Switch company" });
  expect(switcher).toHaveFocus();
  expect(switcher).toHaveAccessibleDescription("Seng Hin Trading Sdn Bhd");

  const confirmed = makeSnapshot({ selection: { companyId: "bayu", period: "2026-11" } });
  rerender(<Sidebar currentPath="/company-setup" select={select} snapshot={confirmed} />);
  expect(switcher).toHaveAccessibleDescription("Bayu Retail Sdn Bhd");
  expect(screen.getByRole("link", { name: "Company setup", current: "page" })).toBeVisible();
});
