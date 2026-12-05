import {
  statementHeadings,
  type StatementField,
  type StatementParseResult,
  type StatementParser,
  type StatementRow,
} from "../../review/contract";

type SourceRow = { row: number; cells: string[] };
type DeclaredBalance = { row: number; balance: string };

class InvalidStatement extends Error {
  constructor(message: string, readonly row?: number, readonly field?: StatementField) {
    super(message);
  }
}

function csvRecords(text: string): SourceRow[] {
  const records: SourceRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let state: "open" | "quoted" | "closed" = "open";
  let line = 1;
  let start = 1;

  const finishCell = () => {
    cells.push(cell);
    cell = "";
    state = "open";
  };
  const finishRecord = () => {
    finishCell();
    if (cells.length > 1 || cells[0].trim()) records.push({ row: start, cells });
    cells = [];
  };

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (state === "quoted") {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') {
        state = "closed";
      } else {
        if (char === "\n" || (char === "\r" && text[index + 1] !== "\n")) line++;
        cell += char;
      }
      continue;
    }
    if (char === ",") {
      finishCell();
    } else if (char === "\r" || char === "\n") {
      finishRecord();
      if (char === "\r" && text[index + 1] === "\n") index++;
      start = ++line;
    } else if (char === '"' && state === "open" && cell === "") {
      state = "quoted";
    } else if (state === "closed" || char === '"') {
      throw new InvalidStatement("Use quotes around a full CSV field and double any quotes inside it.", start,
        statementHeadings[cells.length]);
    } else {
      cell += char;
    }
  }
  if (state === "quoted") {
    throw new InvalidStatement("Close the quoted CSV field.", start, statementHeadings[cells.length]);
  }
  finishRecord();
  return records;
}

function csvRows(bytes: ArrayBuffer): SourceRow[] {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new InvalidStatement("Save the statement as a UTF-8 CSV and try again.");
  }
  const [header, ...rows] = csvRecords(text);
  if (!header || header.cells.length !== statementHeadings.length) {
    throw new InvalidStatement("Use the CSV template with all six headings.", header?.row ?? 1);
  }
  for (const [index, heading] of statementHeadings.entries()) {
    if (header.cells[index].trim() !== heading) {
      throw new InvalidStatement("Use the headings and column order in the CSV template.", header.row, heading);
    }
  }
  return rows;
}

function dateAt(value: string, period: string, row: number): string {
  const input = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  const cimb = /^(\d{1,2})([/\-])(\d{1,2})\2(\d{4}|\d{2})$/.exec(input);
  let date = input;
  if (!iso && cimb) {
    const [, day, , month, year] = cimb;
    const fullYear = year.length === 2 ? period.slice(0, 2) + year : year;
    date = [fullYear, month.padStart(2, "0"), day.padStart(2, "0")].join("-");
  }
  const instant = new Date(date + "T00:00:00.000Z");
  if ((!iso && !cimb) || !Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) {
    throw new InvalidStatement("Enter a real date as YYYY-MM-DD or CIMB day/month/year.", row, "Date");
  }
  if (date.slice(0, 7) !== period) {
    throw new InvalidStatement("The transaction date falls outside the selected month.", row, "Date");
  }
  return date;
}

function moneyAt(value: string, row: number, field: StatementField): number {
  const input = value.trim();
  if (!input && field !== "Balance") return 0;
  const parts = /^(-?)(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(input);
  if (!parts) throw new InvalidStatement("Enter a ringgit amount with at most two decimal places.", row, field);

  const [, sign, whole, fraction = ""] = parts;
  const amount = Number(whole.replaceAll(",", "") + fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) {
    throw new InvalidStatement("This ringgit amount is too large to reconcile safely.", row, field);
  }
  if (sign && field !== "Balance" && amount !== 0) {
    throw new InvalidStatement("Enter a positive debit or credit amount.", row, field);
  }
  return sign && amount !== 0 ? -amount : amount;
}

function ledger(
  source: "csv" | "pdf",
  sourceRows: SourceRow[],
  period: string,
  declared: { opening?: DeclaredBalance; closing?: DeclaredBalance } = {},
): StatementParseResult {
  if (!sourceRows.length) throw new InvalidStatement("The statement contains no transactions.");

  let runningBalance: number | undefined;
  if (declared.opening) {
    runningBalance = moneyAt(declared.opening.balance, declared.opening.row, "Balance");
  }
  let openingBalanceSen = runningBalance;
  const rows: StatementRow[] = [];
  for (const { row, cells } of sourceRows) {
    if (cells.length !== statementHeadings.length) {
      throw new InvalidStatement("Provide all six statement fields, using an empty field where needed.", row);
    }
    const [rawDate, description, reference, rawDebit, rawCredit, rawBalance] = cells;
    const date = dateAt(rawDate, period, row);
    if (rows.length && rows[rows.length - 1].date > date) {
      throw new InvalidStatement("Keep transactions in chronological statement order.", row, "Date");
    }
    if (!description.trim()) throw new InvalidStatement("Enter a transaction description.", row, "Description");
    const moneyOutSen = moneyAt(rawDebit, row, "Money out");
    const moneyInSen = moneyAt(rawCredit, row, "Money in");
    if ((moneyOutSen > 0) === (moneyInSen > 0)) {
      throw new InvalidStatement("Enter an amount on exactly one side of the transaction.", row,
        moneyOutSen > 0 ? "Money in" : "Money out");
    }

    const balanceSen = moneyAt(rawBalance, row, "Balance");
    const delta = moneyInSen - moneyOutSen;
    runningBalance ??= balanceSen - delta;
    openingBalanceSen ??= runningBalance;
    if (!Number.isSafeInteger(runningBalance) || runningBalance + delta !== balanceSen) {
      throw new InvalidStatement("The running balance does not reconcile with this transaction.", row, "Balance");
    }
    runningBalance = balanceSen;
    rows.push({
      ordinal: rows.length + 1, date, description, reference, moneyOutSen, moneyInSen, balanceSen,
    });
  }
  const closingBalanceSen = rows[rows.length - 1].balanceSen;
  if (declared.closing && moneyAt(declared.closing.balance, declared.closing.row, "Balance") !== closingBalanceSen) {
    throw new InvalidStatement("The declared closing balance differs from the last running balance.",
      declared.closing.row, "Balance");
  }
  return {
    outcome: "parsed",
    statement: { source, openingBalanceSen: openingBalanceSen!, closingBalanceSen, rows },
  };
}

export const statementTemplate = statementHeadings.join(",") + "\r\n";

export const statementParser: StatementParser = {
  async parse(scope, file) {
    const mime = file.contentType.split(";")[0].trim().toLowerCase();
    const source = mime === "application/pdf" ? "pdf" : "csv";
    try {
      if (source === "pdf") {
        const { readStatementPdf } = await import("./statement-pdf");
        const result = await readStatementPdf(file.bytes);
        if (result.outcome === "unsupported") throw new InvalidStatement(result.message, result.row, result.field);
        return ledger(source, result.rows, scope.period, result);
      }
      if (mime !== "text/csv" && mime !== "text/plain" && mime !== "application/csv") {
        return { outcome: "invalid", error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "Upload a CSV or selectable-text PDF statement." } };
      }
      return ledger(source, csvRows(file.bytes), scope.period);
    } catch (error) {
      if (!(error instanceof InvalidStatement)) throw error;
      const message = source === "pdf" ? error.message + " You can also use the CSV template." : error.message;
      return { outcome: "invalid", error: { code: "INVALID_STATEMENT", message, row: error.row, field: error.field } };
    }
  },
};
