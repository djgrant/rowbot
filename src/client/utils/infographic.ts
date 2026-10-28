// Turns a table into an infographic design: picks which columns carry the
// story and which visual best tells it.

export type InfographicKind = 'ranking' | 'share' | 'timeline' | 'breakdown' | 'cards';

export interface InfographicStat {
  /** Omitted when the value speaks for itself. */
  label?: string;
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

const UNITS: Record<string, string> = { km: 'km', m: 'm', kg: 'kg', usd: 'USD', mph: 'mph', kmh: 'km/h', ms: 'ms' };

export function humanize(name: string): string {
  const unit = name.match(/_([a-z]+)$/i)?.[1]?.toLowerCase();
  if (unit && UNITS[unit]) return `${humanize(name.slice(0, -unit.length - 1))} (${UNITS[unit]})`;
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
        // Text reads on its own; a bare number needs to say what it counts.
        const n = toNumber(row[c.name]);
        const isYear = c.name === yearCol?.col.name;
        if (n === null || isYear) return { value: String(row[c.name]) };
        return { label: humanize(c.name), value: formatNumber(n) };
      });

  const title = humanize(table);
  const stats: InfographicStat[] = [];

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
      ? { label: labelOf(top.row), value: percent ? `${formatNumber(top.value)}%` : formatNumber(top.value) }
      : null;

    if (!percent && allPositive && rows.length > 1) {
      stats.push({ label: `Total ${humanize(name)}`, value: formatNumber(total) });
    }
    if (!percent && rows.length > 1) {
      stats.push({ label: `Average ${humanize(name)}`, value: formatNumber(total / measure.values.length) });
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
      // A share's measure is just "percent"; the donut already says so.
      measure: share ? null : humanize(name),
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
    return {
      table,
      title,
      kind: 'timeline',
      measure: humanize(name),
      hero: { value: `${Math.min(...years)}–${Math.max(...years)}` },
      stats,
      items,
    };
  }

  if (categoryCol) {
    const members = new Map<string, string[]>();
    for (const row of rows) {
      const group = row[categoryCol.name];
      if (group == null || group === '') continue;
      members.set(String(group), [...(members.get(String(group)) ?? []), labelOf(row)]);
    }
    const sorted = [...members.entries()].sort((a, b) => b[1].length - a[1].length);
    const max = sorted[0]?.[1].length ?? 1;
    return {
      table,
      title,
      kind: 'breakdown',
      measure: humanize(categoryCol.name),
      hero: null,
      stats,
      items: sorted.map(([label, names]) => ({
        label,
        value: names.length,
        display: String(names.length),
        ratio: names.length / max,
        details: names.map((value) => ({ value })),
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
