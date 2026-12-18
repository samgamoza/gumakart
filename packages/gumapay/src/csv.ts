/**
 * RFC 4180 CSV reader. Handles quoted fields, "" escapes, CRLF/LF/CR line ends, a UTF-8 BOM, and
 * `;` or tab separators (some bank exports use them). Kept here, not borrowed from @gumakart/db,
 * so the engine has no GumaKart imports.
 */

export type CsvSeparator = "," | ";" | "\t";

/** Picks the separator that appears most often outside quotes on the first line. */
export function detectSeparator(text: string): CsvSeparator {
  const firstLine = stripBom(text).split(/\r\n|\n|\r/, 1)[0] ?? "";
  let inQuotes = false;
  const counts: Record<CsvSeparator, number> = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === "," || ch === ";" || ch === "\t")) counts[ch]++;
  }
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","]) return "\t";
  return ",";
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Rows of trimmed cells. Blank lines are dropped. */
export function parseCsv(input: string, separator: CsvSeparator = detectSeparator(input)): string[][] {
  const text = stripBom(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const endField = () => {
    row.push(field.trim());
    field = "";
  };
  const endRow = () => {
    endField();
    if (row.some((cell) => cell !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === separator) endField();
    else if (ch === "\n") endRow();
    else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
    } else field += ch;
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}
