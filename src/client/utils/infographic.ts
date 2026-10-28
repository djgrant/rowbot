// Turns a table into an infographic design: picks which columns carry the
// story and which visual best tells it.

export type InfographicKind = 'ranking' | 'share' | 'timeline' | 'breakdown' | 'cards';

export interface InfographicStat {
  label: string;
  value: string;
}

export interface InfographicItem {
  label: string;
  value: number | null;
  display: string;
  /** Value as a fraction of the largest value, 0–1. */
  ratio: number;
  /** Secondary fields shown as small print. */
  details: InfographicStat[];
}

export interface InfographicDesign {
  table: string;
  title: string;
  kind: InfographicKind;
  /** Name of the measure the visual is drawn from. */
  measure: string | null;
  hero: InfographicStat | null;
  stats: InfographicStat[];
  items: InfographicItem[];
}

interface Column {
  name: string;
  type: string;
  pk?: number;
}

const MAX_ITEMS = 12;
const MAX_SHARE_ITEMS = 8;
const MAX_DETAILS = 3;

export function humanize(name: string): string {
  return name
    .replace(/^_+/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[,\s$€£%]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function formatNumber(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${+(n / 1e12).toFixed(1)}T`;
  if (abs >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e4) return `${+(n / 1e3).toFixed(1)}K`;
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function isIdColumn(col: Column): boolean {
  return !!col.pk || /(^id$|_id$|^id_)/i.test(col.name);
}

function isYearColumn(name: string, values: number[]): boolean {
  if (!/(year|founded|born|built|released|created|established|date|since)/i.test(name)) return false;
  return values.length > 0 && values.every((v) => Number.isInteger(v) && v > -5000 && v < 3000);
}

function isPercentColumn(name: string, values: number[]): boolean {
  if (/(percent|pct|share|ratio|_%)/i.test(name)) return true;
  const sum = values.reduce((a, b) => a + b, 0);
  return values.every((v) => v >= 0) && Math.abs(sum - 100) <= 1.5;
}

export function designInfographic(
  table: string,
  schema: Column[],
  rows: Array<Record<string, any>>,
  foreignKeyColumns: Set<string>,
): InfographicDesign {
  const columns = schema.filter((c) => !c.name.startsWith('_'));
  const nonEmpty = (name: string) => rows.map((r) => r[name]).filter((v) => v != null && v !== '');

  const numeric: Array<{ col: Column; values: number[] }> = [];
  const text: Column[] = [];
  for (const col of columns) {
    if (isIdColumn(col) || foreignKeyColumns.has(col.name)) continue;
    const values = nonEmpty(col.name);
    const nums = values.map(toNumber);
    if (values.length > 0 && nums.every((n) => n !== null)) {
      numeric.push({ col, values: nums as number[] });
    } else {
      text.push(col);
    }
  }

  const yearCol = numeric.find(({ col, values }) => isYearColumn(col.name, values));
  const measures = numeric.filter((n) => n !== yearCol);

  // The label is the most distinctive text column, preferring names.
  const labelCol =
    text.find((c) => /^(name|title|label)$/i.test(c.name)) ??
    text.find((c) => new Set(nonEmpty(c.name)).size === rows.length) ??
    text[0] ??
    columns[0];

  const labelOf = (row: Record<string, any>) =>
    String(row[labelCol?.name ?? ''] ?? '—');

  const detailCols = columns.filter(
    (c) => c !== labelCol && !isIdColumn(c) && !foreignKeyColumns.has(c.name),
  );
  const detailsOf = (row: Record<string, any>, skip: string[]) =>
    detailCols
      .filter((c) => !skip.includes(c.name) && row[c.name] != null && row[c.name] !== '')
      .slice(0, MAX_DETAILS)
      .map((c) => {
        const n = toNumber(row[c.name]);
        const isYear = c.name === yearCol?.col.name;
        return {
          label: humanize(c.name),
          value: n !== null && !isYear ? formatNumber(n) : String(row[c.name]),
        };
      });

  const title = humanize(table);
  const stats: InfographicStat[] = [{ label: rows.length === 1 ? 'Entry' : 'Entries', value: String(rows.length) }];

  // A low-cardinality text column with no measure becomes a tally.
  const categoryCol = text.find((c) => {
    if (c === labelCol) return false;
    const distinct = new Set(nonEmpty(c.name)).size;
    return distinct >= 2 && distinct <= 8 && distinct < rows.length;
  });

  const measure = measures[0];

  if (measure) {
    const name = measure.col.name;
    const sorted = rows
      .map((row) => ({ row, value: toNumber(row[name]) }))
      .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
    const max = Math.max(...sorted.map((s) => Math.abs(s.value ?? 0)), 0) || 1;
    const percent = isPercentColumn(name, measure.values);
    const total = measure.values.reduce((a, b) => a + b, 0);
    const allPositive = measure.values.every((v) => v >= 0);
    // Only percentages are safely parts of a whole.
    const share = percent && allPositive && rows.length >= 2 && rows.length <= MAX_SHARE_ITEMS;

    const items = (yearCol && !share
      ? [...sorted].sort((a, b) => toNumber(a.row[yearCol.col.name])! - toNumber(b.row[yearCol.col.name])!)
      : sorted
    )
      .slice(0, MAX_ITEMS)
      .map(({ row, value }) => ({
        label: labelOf(row),
        value,
        display: value === null ? '—' : percent ? `${formatNumber(value)}%` : formatNumber(value),
        ratio: share ? (value ?? 0) / (total || 1) : Math.abs(value ?? 0) / max,
        details: detailsOf(row, [name]),
      }));

    const top = sorted[0];
    const hero = top && top.value !== null
      ? { label: `Top ${humanize(name)} · ${labelOf(top.row)}`, value: percent ? `${formatNumber(top.value)}%` : formatNumber(top.value) }
      : null;

    if (!percent && allPositive && rows.length > 1) {
      stats.push({ label: `Total ${humanize(name)}`, value: formatNumber(total) });
    }
    if (!percent && rows.length > 1) {
      stats.push({ label: `Average`, value: formatNumber(total / measure.values.length) });
    }
    for (const other of measures.slice(1, 3)) {
      const max = Math.max(...other.values);
      stats.push({ label: `Peak ${humanize(other.col.name)}`, value: formatNumber(max) });
    }
    if (yearCol) {
      const years = yearCol.values;
      stats.push({ label: humanize(yearCol.col.name), value: `${Math.min(...years)}–${Math.max(...years)}` });
    }

    return {
      table,
      title,
      kind: share ? 'share' : yearCol ? 'timeline' : 'ranking',
      measure: humanize(name),
      hero,
      stats,
      items,
    };
  }

  if (yearCol) {
    const name = yearCol.col.name;
    const items = [...rows]
      .sort((a, b) => toNumber(a[name])! - toNumber(b[name])!)
      .slice(0, MAX_ITEMS)
      .map((row) => ({
        label: labelOf(row),
        value: toNumber(row[name]),
        display: String(row[name]),
        ratio: 1,
        details: detailsOf(row, [name]),
      }));
    const years = yearCol.values;
    const span = Math.max(...years) - Math.min(...years);
    return {
      table,
      title,
      kind: 'timeline',
      measure: humanize(name),
      hero: { label: `Years spanned`, value: span.toLocaleString() },
      stats: [...stats, { label: humanize(name), value: `${Math.min(...years)}–${Math.max(...years)}` }],
      items,
    };
  }

  if (categoryCol) {
    const counts = new Map<string, number>();
    for (const v of nonEmpty(categoryCol.name)) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const max = sorted[0]?.[1] ?? 1;
    const [topName, topCount] = sorted[0]!;
    return {
      table,
      title,
      kind: 'breakdown',
      measure: humanize(categoryCol.name),
      hero: { label: `Most common ${humanize(categoryCol.name)} · ${topName}`, value: String(topCount) },
      stats: [...stats, { label: `${humanize(categoryCol.name)} groups`, value: String(sorted.length) }],
      items: sorted.map(([label, count]) => ({
        label,
        value: count,
        display: String(count),
        ratio: count / max,
        details: [],
      })),
    };
  }

  return {
    table,
    title,
    kind: 'cards',
    measure: null,
    hero: null,
    stats,
    items: rows.slice(0, MAX_ITEMS).map((row) => ({
      label: labelOf(row),
      value: null,
      display: '',
      ratio: 1,
      details: detailsOf(row, []),
    })),
  };
}
