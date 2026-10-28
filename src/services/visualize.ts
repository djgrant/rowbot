import type { DbSnapshot } from "../types/index.ts";
import {
  numberListFromAnswer,
  textFromAnswer,
  textListFromAnswer,
  type ClairicField,
  type ClairicInput,
} from "./clairic.ts";

const MAX_COLUMNS = 8;
const MAX_NULL_PROBABILITY = 0.05;
const HEADER_ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"] as const;
const MAX_ROWS = 24;
const MAX_NAME_LENGTH = 40;
const MAX_CHART_RATIO = 100;

const FILLER_WORDS = new Set(["a", "an", "the", "of", "and", "or"]);

export type FactColumn = {
  name: string;
  kind: "number" | "text";
  key: string;
};

export type FactSchema = {
  title: string | null;
  columns: FactColumn[];
};

export function largestMarkdownTable(factsheet: string): string | null {
  const lines = factsheet.split(/\r?\n/);
  let best: { text: string; score: number } | null = null;
  for (let index = 0; index < lines.length - 1; index++) {
    const header = lines[index] ?? "";
    const separator = lines[index + 1] ?? "";
    if (!isMarkdownRow(header) || !isMarkdownSeparator(separator)) continue;
    const body: string[] = [];
    for (let row = index + 2; row < lines.length; row++) {
      const line = lines[row] ?? "";
      if (!isMarkdownRow(line)) break;
      body.push(line);
    }
    if (body.length === 0) continue;
    const score = splitMarkdownRow(header).length * body.length;
    const text = [header, separator, ...body].join("\n");
    if (!best || score > best.score) best = { text, score };
  }
  return best?.text ?? null;
}

export function buildConversationState(messages: { content: string }[]): string {
  return messages
    .map((message) => message.content.trim())
    .filter((content) => content.length > 0)
    .join("\n\n");
}

export function buildSchemaRequest(state: string, referenceDate: string): ClairicInput {
  assertReadable(state, referenceDate);
  return {
    model: "clairic",
    state,
    reference_date: referenceDate,
    fields: {
      title: {
        type: "text",
        instructions: "Short title copied exactly from the factsheet. Prefer a heading.",
      },
      ...Object.fromEntries(
        HEADER_ORDINALS.flatMap((ordinal, index) => {
          const number = index + 1;
          return [
            [
              `h${number}`,
              {
                type: "text" as const,
                instructions: `On the header row, copy header cell ${number}, counting cells between pipes from the left. Copy only that cell. Null if it does not exist.`,
              },
            ],
            [
              `n${number}`,
              {
                type: "text" as const,
                instructions: `If header cell ${number} of that header row is a column of numbers, copy that header cell. If the column contains words, return null.`,
              },
            ],
          ];
        }),
      ),
    },
  };
}

export function schemaFromAnswers(state: string, answers: Record<string, unknown>): FactSchema {
  const title = textFromAnswer(answers.title, state)?.replace(/\s+/g, " ").trim() || null;
  const headerCells = markdownHeaderCells(state);
  const columns: FactColumn[] = [];
  for (let index = 1; index <= MAX_COLUMNS; index++) {
    const header = headerName(answers[`h${index}`], state);
    if (header.stop) break;
    if (!header.name || columns.some((column) => column.name.toLowerCase() === header.name?.toLowerCase())) continue;
    if (headerCells.length > 0 && !headerCells.some((cell) => cell.toLowerCase() === header.name?.toLowerCase())) continue;
    const numeric = headerName(answers[`n${index}`], state);
    columns.push({
      name: header.name,
      kind: numeric.name?.toLowerCase() === header.name.toLowerCase() ? "number" : "text",
      key: `c${columns.length + 1}`,
    });
  }
  for (const cell of headerCells) {
    if (columns.some((column) => column.name.toLowerCase() === cell.toLowerCase())) continue;
    columns.push({ name: cell, kind: "text", key: `c${columns.length + 1}` });
  }
  return { title, columns };
}

export function buildDataRequest(state: string, schema: FactSchema, referenceDate: string): ClairicInput {
  assertReadable(state, referenceDate);
  if (schema.columns.length === 0) throw new Error("Clairic schema has no columns");

  const labelColumn = schema.columns[0]?.name ?? "label";
  const fields: Record<string, ClairicField> = {
    rows: {
      type: "list",
      items: "text",
      instructions: `Each cell in the ${labelColumn} column, in table order. Copy the cell exactly. Do not copy the header.`,
    },
  };
  for (const column of schema.columns) {
    fields[column.key] = {
      type: "list",
      items: "number",
      instructions: `Each number in the ${column.name} column, in table order. One number per row. Do not copy the header.`,
    };
    fields[`${column.key}t`] = {
      type: "list",
      items: "text",
      instructions: `Each cell in the ${column.name} column, copied exactly, in table order. One value per row. Do not copy the header.`,
    };
  }
  return { model: "clairic", state, reference_date: referenceDate, fields };
}

export function compileVisualizationSql(args: {
  state: string;
  schema: FactSchema;
  answers: Record<string, unknown>;
  snapshot: DbSnapshot;
  pinnedTables?: string[];
}): string | null {
  const parsed = parseMarkdownTable(args.state);
  const labels = parsed ? parsedLabels(parsed, args.schema) : textListFromAnswer(args.answers.rows, args.state);
  const series = args.schema.columns.map((column) => ({
    column,
    values: columnValues(column, args.answers, args.state, parsed),
  }));
  const count = Math.min(
    MAX_ROWS,
    Math.max(labels.length, ...series.map((entry) => entry.values.length), 0),
  );
  const tableRows = collectRows(labels, series, count);
  if (tableRows.length === 0) return null;

  const pinned = new Set((args.pinnedTables ?? []).filter((name) => typeof name === "string" && name.length > 0));
  const taken = new Set(pinned);
  const main = unusedName(tableNameFromSubject(args.schema.title), taken);
  taken.add(main);

  const columnNames = new Set<string>(["label", "_chart_type"]);
  const sqlColumns = series.map((entry) => {
    const base =
      entry.column.name === "#"
        ? "num"
        : (identifierSlug(entry.column.name) ?? (entry.column.kind === "number" ? "value" : "detail"));
    const safe = base === "label" || base === "_chart_type" ? `${base}_value` : base;
    const ident = unusedName(safe, columnNames);
    columnNames.add(ident);
    return { ...entry, ident };
  });

  const statements: string[] = [];
  for (const name of Object.keys(args.snapshot)) {
    if (pinned.has(name)) continue;
    statements.push(`DROP TABLE IF EXISTS ${quoteIdent(name)};`);
  }

  const declared = [
    `${quoteIdent("label")} TEXT`,
    ...sqlColumns.map((column) => `${quoteIdent(column.ident)} ${columnIsNumeric(column.values) ? "REAL" : "TEXT"}`),
  ];
  statements.push(`CREATE TABLE ${quoteIdent(main)} (${declared.join(", ")});`);
  const insertColumns = [quoteIdent("label"), ...sqlColumns.map((column) => quoteIdent(column.ident))];
  statements.push(
    `INSERT INTO ${quoteIdent(main)} (${insertColumns.join(", ")}) VALUES\n${tableRows
      .map((row) => `(${[sqlString(row.label), ...row.cells.map(sqlCell)].join(", ")})`)
      .join(",\n")};`,
  );

  for (const column of sqlColumns) {
    if (!columnIsNumeric(column.values) || column.column.name === "#") continue;
    const points = tableRows.flatMap((row) => {
      const value = row.cells[sqlColumns.indexOf(column)];
      return typeof value === "number" ? [{ label: row.label, value }] : [];
    });
    if (!chartable(points.map((point) => point.value))) continue;
    const table = unusedName(`${main}_chart_${column.ident}`.slice(0, 60).replace(/_+$/g, "") || "chart", taken);
    taken.add(table);
    statements.push(
      `CREATE TABLE ${quoteIdent(table)} (${quoteIdent("_chart_type")} TEXT, ${quoteIdent("label")} TEXT, ${quoteIdent(column.ident)} REAL);`,
    );
    statements.push(
      `INSERT INTO ${quoteIdent(table)} (${quoteIdent("_chart_type")}, ${quoteIdent("label")}, ${quoteIdent(column.ident)}) VALUES\n${points
        .map((point) => `(${sqlString("bar")}, ${sqlString(point.label)}, ${sqlNumber(point.value)})`)
        .join(",\n")};`,
    );
  }

  return statements.join("\n");
}

type ParsedTable = { headers: string[]; rows: string[][] };

function parseMarkdownTable(table: string): ParsedTable | null {
  const lines = table.split(/\r?\n/).filter((line) => isMarkdownRow(line));
  const header = lines[0] ?? "";
  const separator = lines[1] ?? "";
  if (!isMarkdownSeparator(separator)) return null;
  const headers = splitMarkdownRow(header);
  const rows = lines.slice(2).map((line) => splitMarkdownRow(line));
  if (headers.length === 0 || rows.length === 0) return null;
  return { headers, rows };
}

function parsedLabels(table: ParsedTable, schema: FactSchema): Array<string | null> {
  const preferred = ["title", "item", "name", "label"];
  const index = table.headers.findIndex((header) => {
    const name = header === "#" ? "#" : cleanName(header);
    return name !== null && preferred.includes(name.toLowerCase());
  });
  const fallback = table.headers.findIndex((header) => header.trim() !== "#");
  const chosen = index >= 0 ? index : Math.max(fallback, 0);
  return table.rows.map((row) => presentText(row[chosen] ?? ""));
}

function columnValues(
  column: FactColumn,
  answers: Record<string, unknown>,
  state: string,
  parsed: ParsedTable | null,
): Array<string | number | null> {
  const numbers = numberListFromAnswer(answers[column.key]);
  const texts = textListFromAnswer(
    answers[`${column.key}t`] ?? (column.kind === "text" ? answers[column.key] : undefined),
    state,
  );
  if (!parsed) return column.kind === "number" ? numbers : texts;
  const index = parsed.headers.findIndex((header) => (header.trim() === "#" ? "#" : cleanName(header)) === column.name);
  const cells = index >= 0 ? parsed.rows.map((row) => row[index] ?? "") : [];
  if (index >= 0 && numbersMatchCells(numbers, cells)) return numbers;
  if (index >= 0) return cells.map((cell) => presentText(cell));
  return texts.length > 0 ? texts : numbers;
}

function numbersMatchCells(numbers: Array<number | null>, cells: string[]): boolean {
  if (numbers.length !== cells.length || cells.length < 2) return false;
  let hits = 0;
  for (let index = 0; index < cells.length; index++) {
    const value = numbers[index];
    if (typeof value !== "number") continue;
    const digits = (cells[index] ?? "").replace(/\D/g, "");
    if (digits.includes(String(Math.round(Math.abs(value))))) hits++;
  }
  return hits >= Math.ceil(cells.length * 0.6);
}

function columnIsNumeric(values: Array<string | number | null>): boolean {
  const present = values.filter((value) => value !== null);
  return present.length > 0 && present.every((value) => typeof value === "number");
}

function collectRows(
  labels: Array<string | null>,
  series: { values: Array<string | number | null> }[],
  count: number,
): { label: string; cells: Array<string | number | null> }[] {
  const rows: { label: string; cells: Array<string | number | null> }[] = [];
  for (let index = 0; index < count; index++) {
    const cells = series.map((entry) => entry.values[index] ?? null);
    const rawLabel = labels[index];
    const label = rawLabel ? presentText(rawLabel) : null;
    const presented = cells.map((cell) => (typeof cell === "string" ? presentText(cell) : cell));
    if (!label && presented.every((cell) => cell === null)) continue;
    rows.push({ label: label ?? `Row ${index + 1}`, cells: presented });
  }
  return rows;
}

function presentText(phrase: string): string | null {
  const cleaned = phrase
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || null;
}

function headerName(answer: unknown, state: string): { name: string | null; stop: boolean } {
  if (!answer || typeof answer !== "object") return { name: null, stop: true };
  const record = answer as { p_null?: unknown; value?: unknown };
  const probability = typeof record.p_null === "number" ? record.p_null : 0;
  if (record.value === null || probability > MAX_NULL_PROBABILITY) return { name: null, stop: true };
  const value = textFromAnswer(answer, state);
  if (!value || value.includes("|")) return { name: null, stop: false };
  if (value.trim() === "#") return { name: "#", stop: false };
  return { name: cleanName(value), stop: false };
}

function markdownHeaderCells(state: string): string[] {
  const lines = state.split(/\r?\n/);
  const header = lines[0] ?? "";
  const separator = lines[1] ?? "";
  if (!isMarkdownRow(header) || !isMarkdownSeparator(separator)) return [];
  return splitMarkdownRow(header).flatMap((cell) => {
    if (cell === "#") return ["#"];
    const name = cleanName(cell);
    return name ? [name] : [];
  });
}

function cleanName(phrase: string): string | null {
  const name = phrase
    .replace(/[*_`#|]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:.\[\]"'“”\-]+/g, "")
    .replace(/[\s,;:.\[\]"'“”\-]+$/g, "")
    .trim();
  if (!name || name.length > MAX_NAME_LENGTH || /^\d/.test(name)) return null;
  if (/^(-+|_+|=+)$/.test(name)) return null;
  const words = name.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 4) return null;
  if (words.length === 1 && words[0] && FILLER_WORDS.has(words[0])) return null;
  return name;
}

function isMarkdownRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|");
}

function isMarkdownSeparator(line: string): boolean {
  const cells = splitMarkdownRow(line).filter((cell) => cell.length > 0);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function splitMarkdownRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function assertReadable(state: string, referenceDate: string): void {
  if (!state.trim()) throw new Error("Clairic state is empty");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) throw new Error("reference_date must be an ISO date");
}

function chartable(values: number[]): boolean {
  if (values.length < 2 || values.some((value) => value <= 0)) return false;
  const min = Math.min(...values);
  const max = Math.max(...values);
  return max / min <= MAX_CHART_RATIO;
}

function tableNameFromSubject(subject: string | null): string {
  const slug = identifierSlug(subject ?? "");
  return slug ? slug.slice(0, 40) : "facts";
}

function identifierSlug(input: string): string | null {
  const slug = input
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .replace(/^_+|_+$/g, "");
  if (!slug || /^[0-9]/.test(slug) || slug.startsWith("sqlite_") || slug.startsWith("_cf_")) return null;
  return slug;
}

function unusedName(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; i < 100; i++) {
    const candidate = `${base.slice(0, 48)}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("Could not allocate a table name");
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function sqlCell(value: string | number | null): string {
  if (value === null) return "NULL";
  return typeof value === "number" ? sqlNumber(value) : sqlString(value);
}

function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function sqlNumber(value: number): string {
  if (!Number.isFinite(value)) throw new Error("Refusing a non-finite number");
  const text = Object.is(value, -0) ? "0" : String(value);
  if (!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text)) {
    throw new Error("Refusing a number that is not a SQL numeric literal");
  }
  return text;
}
