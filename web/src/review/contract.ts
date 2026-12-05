import type { ReactNode } from "react";
import type { Snapshot as WorkspaceSnapshot } from "../workspace/contract";

export type ReviewScope = { companyId: string; period: string };
export type StoredReviewScope = ReviewScope & { ownerId: string };
export type Revision = number;
export type FileKind = "statement" | "proof";
export type CheckKind = "parse" | "extract" | "recompute";
export type CheckState = "queued" | "running" | "completed" | "failed";
export type StorageState = "staged" | "available";

export const statementHeadings = [
  "Date", "Description", "Reference", "Money out", "Money in", "Balance",
] as const;
export type StatementField = (typeof statementHeadings)[number];

export const accountingCategories = [
  "Sales", "Purchases", "Rent", "Utilities", "Wages", "EPF and SOCSO",
  "Transport", "Repairs and maintenance", "Professional fees", "Bank charges",
  "Platform fees", "Petty cash", "Drawings (personal)", "Other",
] as const;
export type AccountingCategory = (typeof accountingCategories)[number];

export const proofTypes = [
  "sales_invoice", "delivery_order", "supplier_invoice", "receipt",
  "bill", "payment_voucher", "quotation", "other",
] as const;
export type ProofType = (typeof proofTypes)[number];
export type ConfidentField<T> = { value: T | null; confidence: number };
export type ProofReading = {
  type: ProofType;
  readability: "readable" | "unreadable";
  date: ConfidentField<string>;
  totalSen: ConfidentField<number>;
  party: ConfidentField<string>;
  documentNumber: ConfidentField<string>;
  approvalSignature: ConfidentField<boolean>;
};

export type ReviewErrorCode =
  | "SIGN_IN_REQUIRED" | "ACCESS_DENIED" | "BAD_REQUEST" | "NOT_FOUND"
  | "UNSUPPORTED_MEDIA_TYPE" | "INVALID_STATEMENT" | "INVALID_ALLOCATION"
  | "INVALID_DECISION" | "INVALID_DRAFT" | "STALE_REVISION" | "SELECTION_CHANGED"
  | "CONFIRMATION_REQUIRED" | "SLOT_LIMIT" | "IDEMPOTENCY_CONFLICT"
  | "MONTH_LOCKED" | "OPEN_LINES" | "CHECKS_PENDING" | "SERVICE_UNAVAILABLE";
export type ReviewError = {
  code: Exclude<ReviewErrorCode, "SIGN_IN_REQUIRED">;
  message: string;
  row?: number;
  field?: string;
  lineId?: string;
  retry?: true;
};
export type ReviewErrorResponse = { error: ReviewError | { code: "SIGN_IN_REQUIRED" } };
export type ReviewResult<T> = { ok: true; data: T } | ({ ok: false } & ReviewErrorResponse);

export type StatementRow = {
  ordinal: number;
  date: string;
  description: string;
  reference: string;
  moneyOutSen: number;
  moneyInSen: number;
  balanceSen: number;
};
export type ParsedStatement = {
  source: "csv" | "pdf";
  openingBalanceSen: number;
  closingBalanceSen: number;
  rows: StatementRow[];
};
export type StatementSource = Omit<ParsedStatement, "rows"> & {
  fileVersionId: string;
  filename: string;
};
export type StatementParseResult =
  | { outcome: "parsed"; statement: ParsedStatement }
  | { outcome: "invalid"; error: ReviewError };

export type ReviewFile = {
  fileVersionId: string;
  slotId: string;
  kind: FileKind;
  filename: string;
  contentType: string;
  sizeBytes: number;
  storage: StorageState;
  previousVersionIds: string[];
  check: CheckState | null;
  reading: ProofReading | null;
  usableForMatching: boolean;
  reason: string | null;
};

export type ProofState =
  | "matched" | "partly_matched" | "missing_proof" | "no_proof_expected" | "provisional";
export type QueueCategory = "missing_proof" | "flagged" | "payment_purpose";
export type WarningCode = "possible_duplicate" | "amount_mismatch" | "unsigned_voucher" | "unusually_large";
export type LineWarning = { code: WarningCode; reason: string };
export type DecisionAction = "resolve" | "dismiss" | "assume";
export type ReviewDecision = {
  action: DecisionAction;
  note: string | null;
  basisFingerprint: string;
  verificationReference: string | null;
  decidedAt: string;
};
export type AllocationInput = { fileVersionId: string; amountSen: number };
export type Allocation = AllocationInput & { origin: "auto" | "manual" };
export type MatchCandidate = {
  fileVersionId: string;
  availableSen: number;
  reason: string;
};
export type ReviewRow = StatementRow & {
  id: string;
  amountSen: number;
  party: string | null;
  category: AccountingCategory;
  proofState: ProofState;
  reviewCategory: QueueCategory | null;
  warnings: LineWarning[];
  reasons: string[];
  note: string | null;
  decision: ReviewDecision | null;
};
export type FallbackEvidence =
  | "supplier_copy" | "bank_transfer_record" | "supplier_statement" | "signed_payment_voucher";
export type EvidenceFile = Omit<ReviewFile, "previousVersionIds">;
export type ReviewLineDetail = {
  revision: Revision;
  row: ReviewRow;
  linkMode: "auto" | "manual";
  linked: (Allocation & { file: EvidenceFile; availableSen: number })[];
  candidates: (MatchCandidate & { file: EvidenceFile })[];
  fallbackChoices: FallbackEvidence[];
  decisionBasis: string;
  categoryChoices: readonly AccountingCategory[];
};

export type ReviewSummary = {
  total: number;
  clear: number;
  needsAttention: number;
  percentComplete: number;
  matched: number;
  missingProof: number;
  flagged: number;
  assumed: number;
};
export type CheckProgress = {
  revision: Revision;
  pending: number;
  completed: number;
  failed: number;
  total: number;
  currentFilenames: string[];
  provisional: boolean;
  items: {
    jobId: string;
    kind: CheckKind;
    status: CheckState;
    fileVersionId: string | null;
    filename: string | null;
    error: ReviewError | null;
  }[];
};
export type ReviewActions = {
  upload: boolean;
  loadSample: boolean;
  editLines: boolean;
  editDraft: boolean;
  signOff: boolean;
  signOffBlockedBy: "EMPTY_STATEMENT" | "CHECKS_PENDING" | "OPEN_LINES" | "MONTH_LOCKED" | null;
  export: boolean;
};
export type ReviewSnapshot = ReviewScope & {
  company: { id: string; name: string };
  revision: Revision;
  statement: StatementSource | null;
  summary: ReviewSummary;
  rows: ReviewRow[];
  files: ReviewFile[];
  checks: CheckProgress;
  draftAvailable: boolean;
  signedAt: string | null;
  allowedActions: ReviewActions;
};

export type BatchItem = {
  itemId: string;
  kind: FileKind;
  filename: string;
  replaceSlotId?: string;
};
export type BatchRequest = { batchId: string; items: BatchItem[] };
export type BatchReceipt = {
  batchId: string;
  items: { itemId: string; slotId: string }[];
};
export type UploadRequest = {
  kind: FileKind;
  batchId: string;
  itemId: string;
  file: File;
} & (
  | { replaceSlotId?: never; expectedFileVersionId?: never }
  | { replaceSlotId: string; expectedFileVersionId: string }
);
export type RevisionReceipt = { revision: Revision };
export type RevisionRequest = { expectedRevision: Revision };
export type ProofReceipt = RevisionReceipt & {
  operationId: string;
  fileVersionId: string;
  slotId: string;
  storage: "available";
  check: CheckState;
};
export type StagedOperationReceipt = { operationId: string };
export type ReviewOperation = StagedOperationReceipt & RevisionReceipt & {
  kind: "statement" | "proof" | "sample";
  stage: "staged" | "validating" | "awaiting_confirmation" | "applied" | "cancelled" | "failed";
  nextAction: "wait" | "confirm" | "retry" | "upload" | null;
  error: ReviewError | null;
};
export type RetryReceipt = RevisionReceipt & { jobId: string; fileVersionId: string; check: CheckState };
export type LinkRequest = RevisionRequest & {
  mode: "auto" | "manual";
  allocations: AllocationInput[];
};
export type DecisionRequest = RevisionRequest & {
  category?: AccountingCategory;
  note?: string;
  decision?: DecisionAction;
};
export type LineReceipt = RevisionReceipt & { line: ReviewLineDetail };
export type SignOffRequest = RevisionRequest & { confirmed: true };
export type SignOffReceipt = RevisionReceipt & { signedAt: string };
export type SampleRequest = RevisionRequest & { replaceConfirmed: boolean };

export type DraftItemInput = { lineId: string; question: string };
export type DraftItem = DraftItemInput & {
  date: string;
  amountSen: number;
  party: string;
  reviewCategory: QueueCategory;
  state: "open" | "already_resolved";
};
export type ReviewDraft = RevisionReceipt & {
  version: number;
  status: "not_sent";
  items: DraftItem[];
  activity?: string;
};
export type DraftSuggestRequest = { lineIds: string[] };
export type DraftSuggestReceipt = { items: DraftItem[] };
export type DraftSaveRequest = RevisionRequest & { items: DraftItemInput[]; assistantLineIds?: string[] };
export type DraftEmailRequest = { items: DraftItemInput[] };
export type DraftEmailPreview = { to: string; subject: string; body: string; outstandingCount: number };

export type ScopedCommand<T> = { scope: ReviewScope; input: T };
export type ScopedMutation<T> = ScopedCommand<T> & { idempotencyKey: string };
export type ScopedRead = { scope: ReviewScope; signal?: AbortSignal };
export type ScopedRecordRead<Key extends string> = ScopedRead & Record<Key, string>;
export type Download = { body: Blob; filename: string; contentType: string };

export interface ReviewClient {
  read(request: ScopedRead): Promise<ReviewResult<ReviewSnapshot>>;
  select(request: ReviewScope): Promise<ReviewResult<WorkspaceSnapshot>>;
  statementTemplate(request: ScopedRead): Promise<ReviewResult<Download>>;
  reserveBatch(request: ScopedMutation<BatchRequest>): Promise<ReviewResult<BatchReceipt>>;
  upload(request: ScopedMutation<UploadRequest>): Promise<ReviewResult<ProofReceipt | StagedOperationReceipt>>;
  readOperation(request: ScopedRecordRead<"operationId">): Promise<ReviewResult<ReviewOperation>>;
  confirmOperation(request: ScopedMutation<RevisionRequest> & { operationId: string }): Promise<ReviewResult<ReviewOperation>>;
  cancelOperation(request: ScopedMutation<RevisionRequest> & { operationId: string }): Promise<ReviewResult<ReviewOperation>>;
  advanceChecks(request: ScopedMutation<undefined>): Promise<ReviewResult<CheckProgress>>;
  retryFile(request: ScopedMutation<undefined> & { fileVersionId: string }): Promise<ReviewResult<RetryReceipt>>;
  readOriginal(request: ScopedRecordRead<"fileVersionId">): Promise<ReviewResult<Download>>;
  readLine(request: ScopedRecordRead<"lineId">): Promise<ReviewResult<ReviewLineDetail>>;
  updateLinks(request: ScopedMutation<LinkRequest> & { lineId: string }): Promise<ReviewResult<LineReceipt>>;
  updateLine(request: ScopedMutation<DecisionRequest> & { lineId: string }): Promise<ReviewResult<LineReceipt>>;
  readDraft(request: ScopedRead): Promise<ReviewResult<ReviewDraft>>;
  suggestDraft(request: ScopedCommand<DraftSuggestRequest>): Promise<ReviewResult<DraftSuggestReceipt>>;
  saveDraft(request: ScopedMutation<DraftSaveRequest>): Promise<ReviewResult<ReviewDraft>>;
  previewDraftEmail(request: ScopedCommand<DraftEmailRequest>): Promise<ReviewResult<DraftEmailPreview>>;
  cleanMonth(request: ScopedMutation<RevisionRequest & { confirmed: true }>): Promise<ReviewResult<RevisionReceipt>>;
  loadSample(request: ScopedMutation<SampleRequest>): Promise<ReviewResult<ReviewSnapshot | StagedOperationReceipt>>;
  signOff(request: ScopedMutation<SignOffRequest>): Promise<ReviewResult<SignOffReceipt>>;
  exportCsv(request: ScopedRead): Promise<ReviewResult<Download>>;
}

/** Compare only responses belonging to the active scope. A replay may return an older revision. */
export function invalidatesReviewSnapshot(
  snapshot: ReviewSnapshot,
  scope: ReviewScope,
  receipt: RevisionReceipt,
): boolean {
  return snapshot.companyId === scope.companyId
    && snapshot.period === scope.period
    && snapshot.revision !== receipt.revision;
}

export type StoredOriginal = {
  fileVersionId: string;
  filename: string;
  contentType: string;
  bytes: ArrayBuffer;
};
export interface StatementParser {
  parse(scope: ReviewScope, file: StoredOriginal): Promise<StatementParseResult>;
}

export interface OriginalReader {
  /** Resolve an available original by scope and version, including superseded versions. */
  readOriginal(scope: StoredReviewScope, fileVersionId: string): Promise<StoredOriginal | null>;
}

type ProofReadVersions = { modelVersion: string; promptVersion: string; schemaVersion: string };
type CompletedProofRead<Readability extends ProofReading["readability"]> = ProofReadVersions & {
  outcome: Readability;
  fields: ProofReading & { readability: Readability };
};
export type ProofReadResult =
  | CompletedProofRead<"readable">
  | CompletedProofRead<"unreadable">
  | { outcome: "failed"; error: ReviewError & { retry: true } };
export interface ProofReader {
  read(input: { scope: StoredReviewScope; file: StoredOriginal }): Promise<ProofReadResult>;
}

export type MatchProof = {
  fileVersionId: string;
  digest: string;
  reading: ProofReading;
  usableForMatching: boolean;
  reason: string | null;
};
export type MatchLine = StatementRow & {
  id: string;
  party: string | null;
  manualAllocations: AllocationInput[] | null;
};
export type MatchInput = RevisionReceipt & {
  scope: StoredReviewScope;
  statementGeneration: string;
  lines: MatchLine[];
  currentProofs: MatchProof[];
};
export type LineMatch = {
  lineId: string;
  allocations: Allocation[];
  candidates: MatchCandidate[];
  proofState: Exclude<ProofState, "provisional">;
  reasons: string[];
};
export type MatchResult = RevisionReceipt & {
  statementGeneration: string;
  lines: LineMatch[];
  proofExclusions: { fileVersionId: string; reason: string }[];
};
export type EvaluatedMatch = Omit<MatchResult, "lines"> & {
  lines: (LineMatch & { warnings: LineWarning[]; decisionBasis: string })[];
};
export interface ReviewMatcher {
  match(input: MatchInput): EvaluatedMatch;
}

export type CheckClaim = {
  scope: StoredReviewScope;
  jobId: string;
  leaseToken: string;
  inputRevision: Revision;
  statementGeneration: string | null;
};
export type CheckResult = { published: true; revision: Revision } | { published: false };
export interface ReviewCheckHandlers {
  parse(claim: CheckClaim & { fileVersionId: string }): Promise<CheckResult>;
  extract(claim: CheckClaim & { fileVersionId: string }): Promise<CheckResult>;
  recompute(claim: CheckClaim & { statementGeneration: string }): Promise<CheckResult>;
}

export type DraftSuggestionFacts = Pick<DraftItem, "lineId" | "date" | "amountSen" | "party" | "reviewCategory"> & {
  reasons: string[];
  fallbackChoices: FallbackEvidence[];
};
export interface DraftSuggester {
  suggest(facts: readonly DraftSuggestionFacts[]): Promise<DraftItemInput[]>;
}

export type UploadPanelProps = {
  snapshot: ReviewSnapshot;
  commands: Pick<ReviewClient, "statementTemplate" | "reserveBatch" | "upload" | "readOperation"
    | "confirmOperation" | "cancelOperation" | "retryFile" | "readOriginal">;
  onRevisionChange: (receipt: RevisionReceipt) => void;
};
export type ReviewQueueProps = {
  rows: readonly ReviewRow[];
  summary: ReviewSummary;
  onReview: (lineId: string) => void;
};
export type LineReviewProps = {
  scope: ReviewScope;
  detail: ReviewLineDetail;
  readOriginal: ReviewClient["readOriginal"];
  onClose: () => void;
  children?: ReactNode;
};
export type RequestDrawerProps = {
  scope: ReviewScope;
  draft: ReviewDraft;
  assistantLineIds?: string[];
  openRows: readonly ReviewRow[];
  commands: Pick<ReviewClient, "suggestDraft" | "saveDraft" | "previewDraftEmail">;
  onRevisionChange: (receipt: RevisionReceipt) => void;
  onClose: () => void;
  readOnly?: boolean;
};
export type DecisionEditorProps = {
  scope: ReviewScope;
  detail: ReviewLineDetail;
  canEdit: boolean;
  commands: Pick<ReviewClient, "updateLinks" | "updateLine">;
  onChange: (receipt: LineReceipt) => void;
};
export type AssumptionsListProps = { rows: readonly ReviewRow[] };

const exampleCompany = { id: "example-trading", name: "Example Trading" };

export const emptyReviewExample: ReviewSnapshot = {
  company: exampleCompany,
  companyId: exampleCompany.id,
  period: "2026-11",
  revision: 0,
  statement: null,
  summary: {
    total: 0, clear: 0, needsAttention: 0, percentComplete: 0,
    matched: 0, missingProof: 0, flagged: 0, assumed: 0,
  },
  rows: [],
  files: [],
  checks: {
    revision: 0, pending: 0, completed: 0, failed: 0, total: 0,
    currentFilenames: [], provisional: false, items: [],
  },
  draftAvailable: false,
  signedAt: null,
  allowedActions: {
    upload: true, loadSample: false, editLines: false, editDraft: false,
    signOff: false, signOffBlockedBy: "EMPTY_STATEMENT", export: false,
  },
};

const failedCheckExample: ReviewError = {
  code: "SERVICE_UNAVAILABLE",
  message: "The reader could not finish checking this file.",
  retry: true,
};
const exampleProof: ReviewFile = {
  fileVersionId: "proof-example-v2",
  slotId: "proof-example-slot",
  kind: "proof",
  filename: "example-invoice.pdf",
  contentType: "application/pdf",
  sizeBytes: 512,
  storage: "available",
  previousVersionIds: ["proof-example-v1"],
  check: "failed",
  reading: null,
  usableForMatching: false,
  reason: failedCheckExample.message,
};

export const pendingReviewExample: ReviewSnapshot = {
  ...emptyReviewExample,
  revision: 3,
  files: [
    exampleProof,
    {
      ...exampleProof,
      slotId: "receipt-example-slot",
      fileVersionId: "receipt-example-v1",
      filename: "example-receipt.pdf",
      previousVersionIds: [],
      check: "running",
      reason: null,
    },
  ],
  checks: {
    revision: 3, pending: 1, completed: 0, failed: 1, total: 2,
    currentFilenames: ["example-receipt.pdf"],
    provisional: false,
    items: [
      {
        jobId: "job-proof", kind: "extract", status: "failed",
        fileVersionId: "proof-example-v2", filename: "example-invoice.pdf", error: failedCheckExample,
      },
      {
        jobId: "job-receipt", kind: "extract", status: "running",
        fileVersionId: "receipt-example-v1", filename: "example-receipt.pdf", error: null,
      },
    ],
  },
  allowedActions: { ...emptyReviewExample.allowedActions, signOffBlockedBy: "CHECKS_PENDING" },
};

const exampleWithdrawal: ReviewRow = {
  id: "line-example",
  ordinal: 1,
  date: "2026-11-12",
  description: "ATM withdrawal",
  reference: "",
  moneyOutSen: 45000,
  moneyInSen: 0,
  amountSen: -45000,
  balanceSen: 955000,
  party: null,
  category: "Other",
  proofState: "no_proof_expected",
  reviewCategory: "payment_purpose",
  warnings: [],
  reasons: ["Confirm the purpose of the cash withdrawal."],
  note: null,
  decision: null,
};

export const openReviewExample: ReviewSnapshot = {
  ...emptyReviewExample,
  revision: 4,
  statement: {
    source: "csv",
    fileVersionId: "statement-example-v1",
    filename: "example-statement.csv",
    openingBalanceSen: 1000000,
    closingBalanceSen: 955000,
  },
  files: [{
    fileVersionId: "statement-example-v1",
    slotId: "statement-example-slot",
    kind: "statement",
    filename: "example-statement.csv",
    contentType: "text/csv",
    sizeBytes: 122,
    storage: "available",
    previousVersionIds: [],
    check: "completed",
    reading: null,
    usableForMatching: false,
    reason: null,
  }],
  summary: { ...emptyReviewExample.summary, total: 1, needsAttention: 1 },
  rows: [exampleWithdrawal],
  checks: { ...emptyReviewExample.checks, revision: 4 },
  allowedActions: {
    ...emptyReviewExample.allowedActions,
    editLines: true,
    editDraft: true,
    export: true,
    signOffBlockedBy: "OPEN_LINES",
  },
};

export const openLineExample: ReviewLineDetail = {
  revision: 4,
  row: exampleWithdrawal,
  linkMode: "auto",
  linked: [],
  candidates: [],
  fallbackChoices: [],
  decisionBasis: "example-withdrawal-basis",
  categoryChoices: accountingCategories,
};

const exampleAssumedWithdrawal: ReviewRow = {
  ...exampleWithdrawal,
  category: "Petty cash",
  reviewCategory: null,
  note: "Assume petty cash pending client confirmation.",
  decision: {
    action: "assume",
    note: "Assume petty cash pending client confirmation.",
    basisFingerprint: "example-withdrawal-basis",
    verificationReference: null,
    decidedAt: "2026-12-01T08:30:00Z",
  },
};
export const signedReviewExample: ReviewSnapshot = {
  ...openReviewExample,
  revision: 6,
  rows: [exampleAssumedWithdrawal],
  checks: { ...openReviewExample.checks, revision: 6 },
  summary: { ...emptyReviewExample.summary, total: 1, clear: 1, percentComplete: 100, assumed: 1 },
  signedAt: "2026-12-01T08:35:00Z",
  allowedActions: {
    ...emptyReviewExample.allowedActions,
    upload: false,
    export: true,
    signOffBlockedBy: "MONTH_LOCKED",
  },
};
export const signedLineExample: ReviewLineDetail = {
  ...openLineExample,
  revision: 6,
  row: exampleAssumedWithdrawal,
};
