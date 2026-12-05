import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeSnapshot } from "../../workspace/testing/snapshot";
import { ReviewLanding } from "./ReviewLanding";

describe("ReviewLanding", () => {
  it("shows the English period, selected company, and both counts from each snapshot", () => {
    const snapshot = makeSnapshot({
      selection: { companyId: "meranti", period: "2026-11" },
      summary: { transactionCount: 27, supportingDocumentCount: 9 },
    });
    const { rerender } = render(<ReviewLanding snapshot={snapshot} />);

    expect(screen.getByRole("heading", { level: 1, name: "Month-end review" })).toBeVisible();
    expect(screen.getByText("November 2026")).toHaveAttribute("datetime", "2026-11");
    expect(screen.getByText("Meranti Services Sdn Bhd")).toBeVisible();
    expect(screen.getByText("Transactions").nextElementSibling).toHaveTextContent("27");
    expect(screen.getByText("Supporting documents").nextElementSibling).toHaveTextContent("9");

    rerender(<ReviewLanding snapshot={makeSnapshot({
      selection: { companyId: "bayu", period: "2027-01" },
      summary: { transactionCount: 5, supportingDocumentCount: 2 },
    })} />);

    expect(screen.getByText("January 2027")).toBeVisible();
    expect(screen.getByText("Bayu Retail Sdn Bhd")).toBeVisible();
    expect(screen.getByText("Transactions").nextElementSibling).toHaveTextContent("5");
    expect(screen.getByText("Supporting documents").nextElementSibling).toHaveTextContent("2");

    rerender(<ReviewLanding snapshot={makeSnapshot()} />);
    expect(screen.getByText("Transactions").nextElementSibling).toHaveTextContent(/^0$/);
    expect(screen.getByText("Supporting documents").nextElementSibling).toHaveTextContent(/^0$/);
  });
});
