import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Company } from "../../workspace/contract";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { CompanyDirectory } from "./CompanyDirectory";

function panelFor(contact: string) {
  const panel = screen.getByText(contact).closest("details");
  if (!panel) throw new Error(`No disclosure for ${contact}`);
  return panel;
}

describe("CompanyDirectory", () => {
  it("distinguishes same-name profiles by contact and opens the active company's editor", async () => {
    const user = userEvent.setup();
    const initial = makeSnapshot();
    const sameName = { ...initial.companies[0], id: "same-name", contactName: "Ava Chen" };
    const companies = [...initial.companies, sameName];
    const select = vi.fn();
    const slots = {
      addControl: <button type="button">Add company</button>,
      renderEditor: (company: Company) => <button type="button">Edit {company.contactName}</button>,
      renderSwitch: (company: Company) => (
        <button type="button" onClick={() => select(company.id)}>Switch to company</button>
      ),
    };
    const { rerender } = render(<CompanyDirectory
      snapshot={makeSnapshot({ companies })}
      {...slots}
    />);

    expect(screen.getByRole("heading", { name: "Company setup" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add company" })).toBeVisible();
    for (const company of companies) {
      const panel = panelFor(company.contactName);
      expect(within(panel).getByText(company.name)).toBeVisible();
    }
    expect(panelFor("Mr Tan")).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Edit Mr Tan" })).toBeVisible();

    const alternative = panelFor("Ava Chen");
    expect(alternative).not.toHaveAttribute("open");
    await user.click(within(alternative).getByText(sameName.name));
    expect(alternative).toHaveAttribute("open");
    await user.click(within(alternative).getByRole("button", { name: "Switch to company" }));
    expect(select).toHaveBeenCalledExactlyOnceWith("same-name");

    rerender(<CompanyDirectory
      snapshot={makeSnapshot({ companies, selection: { companyId: "same-name", period: "2026-11" } })}
      {...slots}
    />);
    expect(panelFor("Mr Tan")).not.toHaveAttribute("open");
    expect(panelFor("Ava Chen")).toHaveAttribute("open");
    expect(screen.getByRole("button", { name: "Edit Ava Chen" })).toBeVisible();
  });

  it("expands the new active profile after a confirmed add", () => {
    const snapshot = makeSnapshot();
    const { rerender } = render(<CompanyDirectory snapshot={snapshot} />);
    const added = {
      id: "new-company", name: "Demo Studio", contactName: "Jo Lee",
      email: "jo@example.test", phone: "(03) 100-200", version: 1,
    };
    rerender(<CompanyDirectory snapshot={makeSnapshot({
      companies: [...snapshot.companies, added],
      selection: { companyId: added.id, period: snapshot.selection.period },
    })} />);

    const panel = panelFor(added.contactName);
    expect(panel).toHaveAttribute("open");
    expect(within(panel).getByText(added.email)).toBeVisible();
    expect(within(panel).getByText(added.phone)).toBeVisible();
  });
});
