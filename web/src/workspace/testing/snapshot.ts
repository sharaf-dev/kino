import type { Company, Snapshot } from "../contract";

const seeds: Company[] = [
  { id: "primary", name: "Seng Hin Trading Sdn Bhd", contactName: "Mr Tan" },
  { id: "meranti", name: "Meranti Services Sdn Bhd", contactName: "Ms Lim" },
  { id: "bayu", name: "Bayu Retail Sdn Bhd", contactName: "Ms Lee" },
].map((seed) => ({ ...seed, email: null, phone: null, version: 1 }));

/** Build a fresh synthetic response, defaulting to the first authorized visit. */
export function makeSnapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  const { accountant, companies, selection, summary } = overrides;

  return {
    accountant: { displayName: accountant?.displayName ?? "Demo Accountant" },
    companies: (companies ?? seeds).map(({ id, name, contactName, email, phone, version }) => ({
      id,
      name,
      contactName,
      email,
      phone,
      version,
    })),
    selection: {
      companyId: selection?.companyId ?? "primary",
      period: selection?.period ?? "2026-11",
    },
    summary: {
      transactionCount: summary?.transactionCount ?? 0,
      supportingDocumentCount: summary?.supportingDocumentCount ?? 0,
    },
  };
}
