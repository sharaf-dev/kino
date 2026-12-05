import { getDocument } from "unpdf/pdfjs";
import type { StatementField } from "../../review/contract";

type Part = { text: string; x: number; y: number; width: number };
type PdfRow = { row: number; cells: string[] };
type DeclaredBalance = { row: number; balance: string };
type PdfReadResult =
  | { outcome: "read"; rows: PdfRow[]; opening?: DeclaredBalance; closing?: DeclaredBalance }
  | { outcome: "unsupported"; message: string; row?: number; field?: StatementField };

const headings = [
  /^(?:(?:transaction|posting|txn|value) )?date$/i,
  /^(?:description|particulars|details|transaction details|transaction description)$/i,
  /^(?:ref(?:erence)?(?: no\.?)?|cheque no\.?)$/i,
  /^(?:money out|(?:debits?|withdrawals?)(?: amount)?)$/i,
  /^(?:money in|(?:credits?|deposits?)(?: amount)?)$/i,
  /^(?:(?:running|closing) )?balance$/i,
];
const statementDate = /^(?:\d{4}-\d{2}-\d{2}|\d{1,2}([/-])\d{1,2}\1(?:\d{4}|\d{2}))$/;
const openingLabel = "opening balance|beginning balance|balance brought forward|balance b\\/f|brought forward";
const closingLabel = "closing balance(?: / baki akhir)?|ending balance|balance carried forward|balance c\\/f|carried forward";
const balanceLine = new RegExp(`^(?:(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}) )?(${openingLabel}|${closingLabel})\\s*[:=]?\\s*(.+)$`, "i");
const pageNumberLine = /^(?:page\s+\d{1,3}(?:\s+(?:of|\/)\s+\d{1,3})?|\d{1,3}\s+(?:of|\/)\s+\d{1,3})$/i;
const totalsLabel = /^(?:(?:grand )?totals?|total (?:debits?|credits?|withdrawals?|deposits?))[:.]?$/i;
const finalBalance = /^(?:closing|ending) balance(?: \/ baki akhir)?$/i;
const translatedHeader = /^Tarikh Butiran urus niaga (?:Rujukan )?Pengeluaran Deposit Baki$/i;
const openingBalance = new RegExp(`^(?:${openingLabel})$`, "i");
const layoutMessage = "The PDF does not have a recognizable CIMB transaction table with date, description, debit, credit and running balance.";

function visualLines(parts: Part[]): Part[][] {
  const lines: Part[][] = [];
  for (const part of parts.sort((a, b) => b.y - a.y)) {
    const current = lines[lines.length - 1];
    if (current && Math.abs(current[0].y - part.y) <= 2) {
      current.push(part);
    } else {
      lines.push([part]);
    }
  }
  return lines.map((line) => line.sort((a, b) => a.x - b.x));
}

function headerColumns(line: Part[]): (number | undefined)[] | undefined {
  const columns = headings.map((heading) =>
    line.find(({ text }, index) => heading.test(text.replace(/\s*\((?:RM|MYR)\)$/i, ""))
      || (line[index + 1] && heading.test(text + " " + line[index + 1].text)))?.x);
  const required = columns.filter((column, index) => index !== 2 || column !== undefined);
  if (required.some((column, index) => column === undefined || (index > 0 && column <= required[index - 1]!))) {
    return undefined;
  }
  return columns;
}

function transactionCells(line: Part[], columns: (number | undefined)[]) {
  const cells = headings.map(() => "");
  const debitBoundary = (columns[2] ?? columns[1]!) + (columns[3]! - (columns[2] ?? columns[1]!)) / 2;
  const creditBoundary = (columns[3]! + columns[4]!) / 2;
  const balanceBoundary = (columns[4]! + columns[5]!) / 2;

  const rightEdges: number[] = [];
  for (const { text, x, width } of line) {
    let index: number;
    if (x >= balanceBoundary) index = 5;
    else if (x >= creditBoundary) index = 4;
    else if (x >= debitBoundary) index = 3;
    else if (columns[2] !== undefined && x >= columns[2] - 2) index = 2;
    else if (x >= columns[1]! - 2) index = 1;
    else index = 0;
    const separator = cells[index] && x - rightEdges[index] > 0.5 ? " " : "";
    cells[index] += separator + text;
    rightEdges[index] = x + width;
  }
  return cells.map((cell, index) => index >= 3
    ? cell.replace(/^(?:RM|MYR)\s*/i, "").replace(/^[-–—]$/, "")
    : cell);
}

export async function readStatementPdf(bytes: ArrayBuffer): Promise<PdfReadResult> {
  const task = getDocument({
    data: new Uint8Array(bytes.slice(0)),
    stopAtErrors: true,
    useWasm: false,
    useSystemFonts: false,
    useWorkerFetch: false,
  });
  try {
    const document = await task.promise;
    const records: PdfRow[] = [];
    let columns: ReturnType<typeof headerColumns>;
    let opening: DeclaredBalance | undefined;
    let closing: DeclaredBalance | undefined;
    let carried: DeclaredBalance | undefined;
    let row = 0;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const { items } = await page.getTextContent();
      const lines = visualLines(items.flatMap((item) => "str" in item && item.str.trim()
        ? [{ text: item.str.trim(), x: item.transform[4], y: item.transform[5], width: item.width }]
        : []));
      if (!lines.length) {
        return { outcome: "unsupported", message: `Page ${pageNumber} has no selectable statement text.` };
      }

      const headers = lines.map(headerColumns);
      if (headers.some(Boolean)) columns = undefined;

      let pageHasTransactions = false;
      let previous: { cells: string[]; y: number } | undefined;
      for (const [index, line] of lines.entries()) {
        row++;
        const header = headers[index];
        if (header) {
          columns = header;
          previous = undefined;
          continue;
        }
        const text = line.map((part) => part.text).join(" ");
        if (headers[index - 1] && translatedHeader.test(text)) continue;
        // A full-width footer note starts outside the date column and ends at the page number.
        if (columns && pageHasTransactions && line.length === 1 && line[0].x < columns[0]! - 2
          && lines.slice(index, -1).every(parts => parts.length === 1 && parts[0].x < columns![0]! - 2
            && /^[A-Za-z]/.test(parts[0].text))
          && pageNumberLine.test(lines.at(-1)!.map(part => part.text).join(" "))) break;
        const declaredBalance = balanceLine.exec(text);
        if (declaredBalance && /^[+-]?(?:RM\s*|MYR\s*)?[+-]?[\d,.]+$/i.test(declaredBalance[2])) {
          const [, label, rawBalance] = declaredBalance;
          const entry = { row, balance: rawBalance.replace(/^(?:RM|MYR)\s*/i, "") };
          if (openingBalance.test(label)) {
            if (records.length === 0) opening ??= entry;
          } else if (finalBalance.test(label)) {
            closing = entry;
          } else {
            carried = entry;
          }
          previous = undefined;
          continue;
        }

        if (!columns) {
          if (statementDate.test(line[0].text)) return { outcome: "unsupported", message: layoutMessage, row };
          continue;
        }
        const cells = transactionCells(line, columns);
        const [date, description, reference, debit, credit, balance] = cells;
        if (statementDate.test(date)) {
          records.push({ row, cells });
          previous = { cells, y: line[0].y };
          pageHasTransactions = true;
          // A balance carried forward on an earlier page describes only that page.
          carried = undefined;
          continue;
        }
        if (pageNumberLine.test(text) || totalsLabel.test(line[0].text)) {
          previous = undefined;
          continue;
        }
        if (debit || credit || balance) {
          return {
            outcome: "unsupported", message: "A PDF transaction is missing a valid date.", row, field: "Date",
          };
        }
        if (!date && (description || reference) && previous && previous.y - line[0].y <= 16) {
          for (const index of [1, 2]) {
            if (cells[index]) previous.cells[index] = [previous.cells[index], cells[index]].filter(Boolean).join(" ");
          }
          previous.y = line[0].y;
          continue;
        }
        return { outcome: "unsupported", message: "A PDF table line could not be assigned to a transaction.", row };
      }
      if (!pageHasTransactions) {
        return { outcome: "unsupported", message: `No recognizable transaction rows were found on page ${pageNumber}.` };
      }
    }
    return { outcome: "read", rows: records, opening, closing: closing ?? carried };
  } catch (error) {
    const passwordProtected = error instanceof Error && error.name === "PasswordException";
    return {
      outcome: "unsupported",
      message: passwordProtected ? "Upload an unlocked copy of the statement." : "The PDF statement could not be read.",
    };
  } finally {
    await task.destroy();
  }
}
