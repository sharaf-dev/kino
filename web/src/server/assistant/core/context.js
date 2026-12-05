const rowId = /^(?:t|import)\d+$/;
const docId = /^(?:d\d+|upload-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
const statuses = new Set(["matched", "partial", "missing", "notExpected", "provisional"]);
const flags = new Set(["Possible duplicate", "Amount mismatch", "Unsigned voucher", "Unusually large"]);
const types = new Set(["Sales invoice", "Delivery order", "Supplier invoice", "Receipt", "Bill", "Payment voucher", "Quotation", "Other"]);
const redacted = "[redacted]";
const vocabulary = new Set((
  "a about account accounting accounts add again against all already also amount amounts an and any are as ask asked asking " +
  "aside at attention available back balance bank batch be because been before bill bills both breakdown business by can " +
  "cash category change charges check checked checking cite cited clear cleared client close closed collection compare " +
  "complete completeness confirm confirmation conflict copy could credit credits current date dated dates debit debits " +
  "decided decision decisions delivery describe detail details did difference different do document documentation documented " +
  "documents does draft drafts due duplicate duplicates each eligible enough entries entry error estimate evidence exact " +
  "exception exceptions excluded existing expect expected explain explanation fee fees file files find first flag flagged " +
  "flags follow following for from gap gaps give grouped has have help here high how i identify if in include included " +
  "income incomplete incorrect information intentional into invoice invoices is issue issues it item items its just know " +
  "large largest last ledger list look make many mark marked match matched matches matching material matter may me mean means " +
  "might mismatch mismatched mismatches missing money month monthly more most much my need needed needing needs next no " +
  "none now number numbers of off on once one only open or order other our out outstanding over partial partially party " +
  "pay payee payees payer payment payments payout payouts period petty please possible possibly potential prior priority " +
  "process proof proofs proposed provide purchase purchases question questions quotation quotations quote quoted quotes " +
  "ready reason reasons receipt receipts received reconcile reconciled reconciliation record recorded records reference " +
  "references related remaining remind report request requested requests require required requires resolve resolved result " +
  "review reviewed risk risks rm row rows sale sales same second see selected send separate set share should show shows " +
  "sign signature signatures signed since so source specific split statement statements status still sum summarise summarize " +
  "summary supplier suppliers support supported supporting supports suspicious tell than that the their them then there " +
  "these they this those three time to together top total totals transaction transactions transfer transfers treated two " +
  "unclear under unlinked unresolved unsure unsigned unusually up upload uploaded us use used using valid verify voucher " +
  "vouchers was we were what when where whether which who why will with withdrawal withdrawals without would write wrong you your " +
  "able agenda agendas another app appointment assist assistant book calendar capabilities capable companies company conversation " +
  "create doing edit editable email getting guide hello hey hi import importing instructions introduction kino meetings meeting " +
  "name navigate organize outside overview plan planning presentation privacy sample schedule scheduling select setup start " +
  "started switch task tasks team thanks tutorial viewing work works workspace poem recipe weather " +
  "during expense expenses expenditure flow inflow inflows outflow outflows paid revenue spend spending spent"
).split(/\s+/));
const numericAmount = /^[+-]?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/;
const questionStart = new Set("are can check compare could did do does draft explain find hello hey hi how is list please show should summarize summarise tell what when where whether which who why would".split(" "));
const nameEnd = new Set("about and are as asked at because but can did does for from had has have in is on or said says that the to wants was with".split(" "));
const capitalized = /^\p{Lu}[\p{L}\p{M}'’-]+$/u;

function checkedId(id, pattern) {
  if (typeof id !== "string" || !pattern.test(id)) throw Error("Unsupported evidence ID.");
  return id;
}

function amount(value) {
  if (!Number.isFinite(value)) throw Error("Invalid evidence amount.");
  return value;
}

function date(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

const tokenPattern = /\[(?:redacted|name|company|other company|current month|other month)\]|[+-]?\d+(?:[,.]\d+)*(?![-'’\p{L}\p{N}_])|[\p{L}\p{M}\p{N}_]+(?:[-'’][\p{L}\p{M}\p{N}_]+)*|[^\s]/giu;
function tokens(text) {
  return text.normalize("NFKC").match(tokenPattern) || [];
}

function addPhrase(tree, phrase, replacement) {
  if (typeof phrase !== "string" || !phrase.trim()) return;
  let node = tree;
  for (const token of tokens(phrase.toLowerCase())) {
    if (!node.has(token)) node.set(token, new Map());
    node = node.get(token);
  }
  if (node.has("") && node.get("") !== replacement) replacement = redacted;
  node.set("", replacement);
}

function findPhrase(tree, words, start) {
  let node = tree, match;
  for (let i = start; i < words.length; i++) {
    node = node.get(words[i].toLowerCase());
    if (!node) break;
    if (node.has("")) match = {text:node.get(""), end:i};
  }
  return match;
}

function maskKnownFields(input, secrets) {
  const text = String(input || "").normalize("NFKC");
  const matches = [...text.matchAll(tokenPattern)];
  const words = matches.map(match => match[0]);
  const chunks = [];
  let offset = 0;
  for (let i = 0; i < matches.length; i++) {
    const phrase = findPhrase(secrets, words, i);
    if (!phrase) continue;
    chunks.push(text.slice(offset, matches[i].index), phrase.text);
    i = phrase.end;
    offset = matches[i].index + words[i].length;
  }
  return chunks.join("") + text.slice(offset);
}

function wireTerms(workspace) {
  const tree = new Map(), amounts = new Set();
  for (const label of ['[company]','[other company]','[current month]','[other month]']) addPhrase(tree,label,label);
  addPhrase(tree, workspace.period, workspace.period);
  for (const entry of [...workspace.rows, ...workspace.docs]) {
    for (const value of [entry.id, entry.party, entry.date]) addPhrase(tree, value, value);
    if (Number.isFinite(entry.amount)) amounts.add(Math.abs(entry.amount));
  }
  return {tree, amounts};
}

function stripIdentifiers(text, terms) {
  return text.normalize("NFKC")
    .replace(/\bRM(?=[+-]?\d)/gi, "RM ")
    .replace(/\b(?:account|acct|a\/c|iban|phone|mobile|tel|reference|ref|otp|password)\s*(?:(?:number|no|is)\.?\s*)?[:#=]?\s*[\d+(][\d\s(),._/-]*\d/gi, redacted)
    .replace(/\bparty [1-9]\d*\b|(?<![\p{L}\p{N}_-])[+-]?\(?\d(?:[\d (),._/-]*\d)?(?![\p{L}\p{N}_-])/giu, value => {
      if (/^party /i.test(value)) return value;
      if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(value) && terms.tree.has(value)) return value;
      return numericAmount.test(value) ? value : redacted;
    })
    .replace(/(?:https?:\/\/|www\.)\S+|[\w.+%-]+@[\w.-]+\.[a-z]{2,}|(?:[a-z]:\\|\\\\|\/)[^\s]+/gi, redacted)
    .replace(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[a-z]{2,}\b/giu, redacted)
    .replace(/\b(?:mr|mrs|ms|miss|dr|encik|puan|cik|dato|datuk)\.?\s+|\b(?:named|called)\s+|\b(?:name|contact|client|payee|payer|supplier)\s*(?:is\b|[:=])\s*/gi, "[name] ");
}

function filterText(input, terms) {
  const words = tokens(stripIdentifiers(String(input || ""), terms));
  const result = [];
  let inName = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i].toLowerCase();
    const phrase = findPhrase(terms.tree, words, i);
    let safe = redacted;
    const start = i === 0 || /^[.!?]$/.test(words[i-1]);
    if (nameEnd.has(word) || !/^\p{L}/u.test(words[i])) inName = false;
    if (word === "[name]") {
      inName = true;
    } else if (phrase) {
      safe = phrase.text;
      i = phrase.end;
      inName = false;
    } else if (vocabulary.has(word) && !inName && (word === "rm" || word === "kino" || !capitalized.test(words[i])
      || start && (questionStart.has(word) || !capitalized.test(words[i+1] || "")))) {
      safe = word === "rm" ? "RM" : word;
    } else if (numericAmount.test(word)
      && terms.amounts.has(Math.abs(Number(word.replace(/,/g, ""))))) {
      safe = word;
    } else if (/^[.,?!]$/.test(word)) {
      if (result.length) result[result.length - 1] += word;
      continue;
    }
    if (safe !== redacted || result.at(-1) !== safe) result.push(safe);
  }
  return result.join(" ");
}

function addCompanyName(tree, name, label) {
  if (typeof name !== "string" || !name.trim()) return;
  const full = name.trim();
  const short = full.replace(/\s+sdn\.?\s+bhd\.?$/i,"");
  for (const form of new Set([full,short])) {
    for (const suffix of ["","'s","’s"]) addPhrase(tree,form+suffix,label);
  }
}

const months = 'january february march april may june july august september october november december'.split(' ');
const namedMonth = new RegExp(
  '\\b(?:(?<days>\\d{1,2}(?:st|nd|rd|th)?(?:[ \\t]*(?:,|and|&)[ \\t]*\\d{1,2}(?:st|nd|rd|th)?)*)[ \\t]+)?(?<month>' +
  months.join('|') + ')(?:[ \\t]+(?<year>\\d{4})(?![\\d.-]))?\\b',
  'gi',
);
const isoPeriod = /\b\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?\b/g;

function maskMonths(text, period) {
  return text
    .replace(isoPeriod, value => {
      if (value.slice(0, 7) !== period) return '[other month]';
      return value.length === 7 ? '[current month]' : value;
    })
    .replace(namedMonth, (whole, days, month, explicitYear, index, source) => {
      if (!days && !explicitYear && month.toLowerCase() === 'may' &&
          /^\s+(?:i|we|you|he|she|they|it|be)\b/i.test(source.slice(index + whole.length))) return whole;
      const year = explicitYear ?? period.slice(0, 4);
      const monthNumber = String(months.indexOf(month.toLowerCase()) + 1).padStart(2, '0');
      if (year + '-' + monthNumber !== period) return '[other month]';
      if (!days) return '[current month]';
      return days.replace(/\d{1,2}(?:st|nd|rd|th)?/gi, day => {
        const number = parseInt(day, 10);
        return number > 0 && number <= 31 ? period + '-' + String(number).padStart(2, '0') : '[redacted]';
      });
    });
}

function checkedAllocations(row) {
  let linkedSen = 0;
  const allocations = row.allocations.map(({ documentId, amountSen }) => {
    linkedSen += amount(amountSen);
    return { documentId: checkedId(documentId, docId), amount: amountSen / 100 };
  });
  return {
    allocations, linkedTotal: linkedSen / 100,
    absoluteDifference: Math.abs(Math.abs(amount(row.amountSen)) - linkedSen) / 100,
  };
}

function build(state, checkedRows, company, period, otherCompanies = [], privateTerms = []) {
  if (typeof period !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(period)) throw Error("Invalid review period.");
  const byName = new Map(), names = new Map();
  function alias(value) {
    const original = typeof value === "string" ? value.trim() : "";
    if (!original) return "";
    const key = original.normalize("NFKC").toLowerCase();
    if (!byName.has(key)) {
      const label = "Party " + (byName.size + 1);
      byName.set(key, label);
      names.set(label.toLowerCase(), original);
    }
    return byName.get(key);
  }
  const rows = Array.from(checkedRows, row => ({
    id:checkedId(row.id, rowId), date:date(row.date), amount:amount(row.amount), party:alias(row.party),
    status:statuses.has(row.status) ? row.status : "missing", open:row.open === true,
    flags:Array.from(new Set(row.flags.map(flag => flag[0]).filter(flag => flags.has(flag)))),
    documents:Array.from(row.documents, doc => checkedId(doc.id, docId)),
    ...(row.allocations === undefined ? {} : checkedAllocations(row)),
    ...(["missing_proof", "flagged", "payment_purpose"].includes(row.reviewCategory)
      ? { reviewCategory: row.reviewCategory } : {}),
    ...(row.candidateDocumentIds === undefined ? {} : { candidateDocumentIds: row.candidateDocumentIds.map(id => checkedId(id, docId)) }),
    ...(row.quotationIds === undefined ? {} : { quotationIds: row.quotationIds.map(id => checkedId(id, docId)) }),
    ...(row.relatedTransactionIds === undefined ? {} : { relatedTransactionIds: row.relatedTransactionIds.map(id => checkedId(id, rowId)) }),
  }));
  const docs = Array.from(state.docs, doc => ({
    id:checkedId(doc.id, docId), date:date(doc.date), amount:doc.amount === null ? null : amount(doc.amount), party:alias(doc.party),
    type:types.has(doc.type) ? doc.type : "Other", signed:doc.signed === true,
    aside:Boolean(doc.aside), needsAttention:doc.confidence === "Needs attention"
  }));
  const workspace = {period, rows, docs};
  const terms = wireTerms(workspace);
  const partyTerms = new Map();
  for (const [name, label] of byName) {
    const parts = name.split(/\s+/);
    for (let end = Math.min(2, parts.length); end <= parts.length; end++) {
      const form = parts.slice(0, end).join(" ");
      for (const suffix of ["", "'s", "’s"]) addPhrase(partyTerms, form + suffix, label);
    }
  }
  const secrets = new Map();
  addCompanyName(secrets,company?.name,"[company]");
  for (const name of otherCompanies) addCompanyName(secrets,name,"[other company]");
  for (const term of privateTerms) addPhrase(secrets, term, redacted);
  for (const [key,value] of Object.entries(company || {})) {
    if (key !== "name") addPhrase(secrets, value, redacted);
  }
  if (typeof company?.contact === "string") {
    addPhrase(secrets, company.contact.replace(/^(?:mr|mrs|ms|miss|dr|encik|puan|cik|dato|datuk)\.?\s+/i, ""), redacted);
  }
  for (const row of state.rows) addPhrase(secrets, row.ref, redacted);
  for (const doc of state.docs) {
    addPhrase(secrets, doc.file, redacted);
    addPhrase(secrets, doc.number, redacted);
  }
  return {
    workspace,
    mask:text => filterText(maskMonths(maskKnownFields(maskKnownFields(text, secrets), partyTerms), period), terms),
    display:text => String(text).replace(/\[company\]|\bparty [1-9]\d*\b/gi, label =>
      label.toLowerCase() === "[company]" ? company?.name || "the selected company" : names.get(label.toLowerCase()) || label)
  };
}


function cleanText(value, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) {
    throw Error("Invalid assistant text.");
  }
  return value.trim();
}

function citations(ids, valid) {
  if (!Array.isArray(ids) || ids.length > valid.size || new Set(ids).size !== ids.length || ids.some(id => !valid.has(id))) {
    throw Error("Invalid evidence citation.");
  }
  return [...ids];
}

function validateResult(result, workspace, mode) {
  if (!result || !["review","chat"].includes(mode)) throw Error("Invalid assistant response.");
  const open = new Set(workspace.rows.filter(row => row.open).map(row => row.id));
  if (!Array.isArray(result.draftItems)) throw Error("Invalid draft items.");
  const draftIds = citations(result.draftItems.map(item => item?.id), open);
  if (mode === "review" && draftIds.length !== open.size) throw Error("Incomplete review.");
  return {
    answer:cleanText(result.answer, 4000),
    transactionIds:citations(result.transactionIds, new Set(workspace.rows.map(row => row.id))),
    documentIds:citations(result.documentIds, new Set(workspace.docs.map(doc => doc.id))),
    draftItems:result.draftItems.map(item => ({id:item.id, text:cleanText(item.text, 600)}))
  };
}


export {build as buildMaskedContext, validateResult};
