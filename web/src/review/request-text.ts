import type { DraftItem, QueueCategory } from "./contract";

export const draftQuestionLimit = 600;
export const requestCategories: Record<QueueCategory, string> = {
  missing_proof: "Missing proof",
  flagged: "Flagged",
  payment_purpose: "Payment purpose",
};
export const requestCategoryOrder: readonly QueueCategory[] = ["missing_proof", "flagged", "payment_purpose"];

const money = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" });

export function requestTransaction({ date, party, amountSen }: Pick<DraftItem, "date" | "party" | "amountSen">) {
  const amount = money.format(Math.abs(amountSen) / 100);
  return `${date} · ${party} · ${amount}`;
}

export function draftQuestionIssue(question: string): string | null {
  const text = question.trim();
  if (!text) return "Enter a question or remove this item.";
  if (text.length > draftQuestionLimit) return `Use ${draftQuestionLimit} characters or fewer.`;
  if (/\b[a-z][a-z0-9+.-]*:\/\/|\b(?:mailto|tel|data|javascript):|\bwww\.|\b(?:[a-z0-9-]+\.)+[a-z]{2,63}\b/iu.test(text.normalize("NFKC"))) {
    return "Remove the link. The client request uses the usual upload page.";
  }
  return null;
}
