# Month-end review rules

The importer, matcher, review drawer, summary, export and evaluation fixture share these rules. All identifiers resolve inside one company-month and active statement revision. Use integer sen for every monetary comparison and civil dates for day windows. A decision or model suggestion cannot manufacture a proof allocation. Sources are [FR-003 through FR-015 and FR-021 through FR-026](../spec.md), the [PRD, pp. 5–10 and 19](../../../Kino-PRD.pdf) and the [November design data](../../../design-reference/data.js).

## Inputs

- Statement columns, in order, are `Date`, `Description`, `Reference`, `Money out`, `Money in`, `Balance`. Preserve source row order and the original reference, including an empty reference. Accept ISO dates and unambiguous CIMB day/month/year dates in the selected period. Read quoted CSV cells and UTF-8 BOM. Reject missing headers, malformed amounts, sub-cent amounts, missing description, a negative debit/credit, a line without exactly one positive side, or an empty statement. A blank or zero opposite side means zero. Allow signed running balances. Reconcile in source ledger order, preserving same-day ties. Report source row and field. For a supported PDF, validate declared opening and closing balances when available. Otherwise infer opening from the first row, and verify every subsequent running balance and the closing figure. Scans and unrecognized layouts get CSV template guidance.
- The eight proof types are Sales invoice, Delivery order, Supplier invoice, Receipt, Bill, Payment voucher, Quotation and Other. Store the source/version, type, date, amount, party, number, voucher signature detection, per-field confidence and reason for extraction or eligibility problems. Use explicit unknowns for unreadable fields. A blank or unreadable original remains inspectable with Needs attention. A service failure yields Check failed, and retry uses the same original. Neither supplies verified evidence.
- Accounting category choices, in order, are Sales, Purchases, Rent, Utilities, Wages, EPF and SOCSO, Transport, Repairs and maintenance, Professional fees, Bank charges, Platform fees, Petty cash, Drawings (personal), Other. Preserve the accountant's selection on recomputation. Default unclassified transactions to Other.

## Eligibility and allocation

1. Use current, verified proof versions only. Identify byte-identical originals by digest within the company-month. One eligible representative may contribute value, and each duplicate retains a reason and its own upload history. Re-elect the representative if its current file changes. Set aside quotations, marketing material and proof outside applicable dates with an explanation. A document in an earlier month can support payment on credit. An unrelated older receipt does not qualify solely because its date falls inside the window. A delivery order with no monetary entitlement can corroborate an invoice but cannot add monetary coverage a second time. An unsigned voucher with otherwise verified fields is usable and raises the approval warning.
2. Match compatible direction and document type, party and dates before allocating money. Accept payment date minus 60 days through payment date plus three days inclusive. Compare parties case-insensitively after normalizing punctuation, spacing, bank transfer prefixes and recognized legal suffixes. Use exact normalized names or unambiguous matching party tokens. A shared generic word, amount or filename alone is insufficient. Missing or low-confidence facts needed for matching keep the line open. Keep candidate IDs, amounts and human-readable reasons.
3. Reserve confirmed manual allocations first. Give explicit invoice references priority over name-only matches. Consider a single invoice, combinations of eligible invoices, and instalments across identifiable payments. Split an invoice only where residuals and related bank lines or explicit manual amounts explain the split. An oversized invoice is not by itself evidence of an instalment. A unique documented group of whole invoices can show partial coverage even when their total exceeds the bank line. Thus the marketplace payout compares RM3,920.00 in invoices to RM3,812.40 received. Preserve the difference instead of silently allocating a platform fee. Sum allocations against each document across all lines and reject a change that exceeds its verified face value. Compute residuals with every affected line in the same consistent revision.
4. Use a bounded search per party/date group. Preserve relevant candidates when exhaustive comparison is unavailable. If multiple plausible explanations survive, or uniqueness cannot be established within the search budget, reserve no disputed money automatically. Show Multiple possible matches under Missing proof with the candidates for manual selection. Do not resolve a tie by upload order. For the sample duplicate payment, the preprocessed fixture explicitly links the 17 November payment to the sole evidence and preserves the other payment as missing. Fresh imports must rely on available references, dates or accountant verification.
5. Full coverage requires at least one eligible funded allocation and absolute difference of at most 5 sen. A nonzero supported amount outside that tolerance yields Partly matched. No supported amount yields Missing proof. Recognized bank fees and ATM withdrawals use No proof expected. ATM still requires a purpose decision. Manual unlink suppresses the removed suggestion for that line until return to automatic matching. Replacing proof, changing an allocation or restoring automatic matching updates affected peers, flags, decision validity, and counts together. Keep old originals inspectable.

## Warnings and queue

| Warning | Trigger | Reason must identify |
| --- | --- | --- |
| Possible duplicate | Same normalized payee, direction and amount within three calendar days inclusive, sharing only one applicable supporting document | Other payment date and the single supporting document |
| Amount mismatch | Positive linked evidence differs from the bank amount by more than 100 sen | Bank amount, evidence amount and absolute difference |
| Unsigned voucher | Linked payment voucher with no detected approval signature | Voucher number or file label |
| Unusually large | Outgoing payment strictly above both 500,000 sen and three times the selected month's median outgoing payment | Payment and median used, including even-sized populations using the midpoint |

Evaluate all applicable warnings independently. Low-confidence signature detection must remain visible for verification. Store the evidence basis of each decision, including referenced versions, allocations and warnings. Dismiss and Record assumption require a nonblank note. Resolve requires recorded verification or a resolution note. Preserve unrelated decisions through recalculation. If a changed basis introduces an unresolved issue, reopen the line. For incomplete proof offer relevant choices from supplier copy, bank transfer record, supplier statement, and internal payment voucher signed by a director.

Each unresolved line has one queue category. Assign Missing proof for absent, ambiguous or partial monetary coverage, Flagged for matched lines with warnings, and Payment purpose for an unexplained ATM withdrawal. A saved valid decision closes the line while leaving its evidence and reasons inspectable. A bank fee with no issues is clear. Show all open lines first in All transactions, then clear lines, with stable date and source position inside each group.

| Measure | Computation |
| --- | --- |
| Needs attention, Clear, Complete | Count unique open lines. Clear is total minus open. Complete is nearest whole percent of clear divided by total. An empty month shows zero transactions and no division. |
| Matched filter | All lines with full proof coverage, including open lines with warnings |
| Missing proof filter | Open Missing proof category, including partial and ambiguous |
| Flagged filter | Open Flagged category |
| Assumed filter | Lines with a current Record assumption decision |

Search description, reference, signed or absolute displayed amount and flag label inside the selected set. Search and pagination cannot change totals. The Needs attention badge always counts the full month's open queue.

## November acceptance oracle

Load the preprocessed snapshot only into the unsigned canonical Seng Hin Trading November 2026 month. Use a fixture manifest tying every bank row and proof version to a retrievable synthetic original, expected type, confidence and eligibility, line allocations, warnings, decision and notes. Assign fixture IDs independent of filenames. The [reference ZIP](../../../design-reference/november-sample-files.zip) supplies one CSV and 41 PDFs. The design sample contains 48 supporting records and prefilled decisions. Provide actual synthetic bytes for the additional sample records, including a byte-identical duplicate and the low-quality image. Derive the seed without live model calls. Verify the full manifest before publishing the seed revision.

| November case | Expected |
| --- | --- |
| Reconciliation | 38 bank lines, opening RM28,450.00, closing RM9,840.90 |
| Overall | 33 clear (31 matched without open issues, one assumed withdrawal, one fee), five needing attention, 87% complete |
| Tiles and filters | Matched 33, Missing proof 3, Flagged 2, Assumed 1. The default queue has five rows, Payment purpose zero. All transactions has 38. |
| Soon Lee Industrial | Two RM1,180 payments, 17 and 18 November, one invoice. Both show the duplicate warning. The 17th is matched and Flagged, the 18th is Missing proof. |
| Kwan Engineering | RM6,500 matched to PV-0412. Unsigned voucher and Unusually large on one Flagged row. |
| Ah Seng Hardware | RM2,400 Missing proof. QT-2400 stays set aside. |
| Marketplace payout | RM3,812.40 in, two invoices for RM1,800 and RM2,120, partly matched, RM107.60 difference. Missing proof contains this row. |
| ATM and monthly bank fee | RM450 ATM withdrawal retains its petty-cash assumption. RM12 bank fee stays clear with No proof expected and outside all tiles. |

The prototype labels the sole Soon Lee file PV-119 as a payment voucher. The [specified acceptance example](../spec.md#november-sample-acceptance-example) and PRD p. 19 identify an invoice. Supply a synthetic supplier-invoice original for that seed slot and match its metadata to the bytes. Keep the published upload ZIP intact and label its voucher according to its content when evaluating fresh imports.

For fresh-upload evaluation, use a separately labelled synthetic corpus of approximately 40 bank lines and 50 proofs with known classifications, line-to-document sets, exclusions and all four warning types. Include boundary cases (5 vs 6 sen, RM1 vs RM1.01, day −60/−61 and +3/+4), split payment, combined invoices, ambiguous equal choices, duplicates, blank and unreadable files, and a corrected replacement. Measure document-type accuracy by file, assignment accuracy by expected set per line, and false matches on absent-proof lines separately. Report actual elapsed time from first upload through settled results. Seed loading is an independent demonstration and provides no measurement of live model accuracy or throughput.
