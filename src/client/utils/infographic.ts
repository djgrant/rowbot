// Turns a table into an infographic design: picks which columns carry the
// story and which visual best tells it. The model can choose the visual with a
// _visual column; otherwise it's inferred from the data.

export const VISUALS = [
  'figures',
  'ranking',
  'share',
  'trend',
  'timeline',
  'steps',
  'versus',
  'scale',
  'isotype',
  'quote',
  'profile',
  'spectrum',
  'matrix',
  'glossary',
] as const;

export type Visual = (typeof VISUALS)[number];
export type InfographicKind = Visual | 'breakdown' | 'cards';

/** Other names the model (or a _chart_type) might use for a visual. */
const ALIASES: Record<string, Visual> = {
  bar: 'ranking',
  line: 'trend',
  pie: 'share',
  doughnut: 'share',
  donut: 'share',
  waffle: 'share',
  stats: 'figures',
  numbers: 'figures',
  facts: 'profile',
  process: 'steps',
  comparison: 'versus',
  compare: 'versus',
  quotes: 'quote',
  definitions: 'glossary',
  icons: 'isotype',
  quadrant: 'matrix',
  scatter: 'matrix',
};

export interface InfographicStat {
  /** Omitted when the value speaks for itself. */
  label?: string;
  value: string;
}

export interface InfographicCell {
  display: string;
  /** Share of the largest value in the row, when every subject has a number. */
  ratio: number | null;
}

export interface InfographicItem {
  label: string;
  value: number | null;
  display: string;
  /** Value as a fraction of the largest value, 0–1. */
  ratio: number;
  /** Secondary fields shown as small print. */
  details: InfographicStat[];
  icon?: string;
  /** A sentence or two of running text: a quote, definition or description. */
  note?: string;
  /** Position along the axes, 0–1. */
  x?: number;
  y?: number;
  /** One per subject, for versus. */
  cells?: InfographicCell[];
}

export interface InfographicAxis {
  /** Omitted when the ends name the axis, as in cheap_to_expensive. */
  name?: string;
  low: string;
  high: string;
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
  /** Spans the full width of the page. */
  wide: boolean;
  xAxis?: InfographicAxis;
  yAxis?: InfographicAxis;
  subjects?: string[];
  /** How many things one icon stands for. */
  perIcon?: number;
}

interface Column {
  name: string;
  type: string;
  pk?: number;
}

type Row = Record<string, any>;
interface Measure {
  col: Column;
  values: number[];
}

const MAX_ITEMS = 12;
const MAX_SHARE_ITEMS = 8;
const MAX_FIGURES = 6;
const MAX_DETAILS = 3;
const MAX_ICONS = 20;
const WIDE_TREND_ITEMS = 8;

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

/** Text is shown as written; numbers are shortened, except ones that read like years. */
function formatValue(raw: unknown): string {
  if (raw == null) return '';
  if (typeof raw === 'string' && !/^-?\d{5,}(\.\d+)?$/.test(raw.trim())) return raw.trim();
  const n = toNumber(raw);
  if (n === null) return String(raw);
  if (Number.isInteger(n) && n >= 1000 && n < 2100) return String(n);
  return formatNumber(n);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Writes an ISO date as 7 Jan 1610; a 1 January date is usually a stand-in for the year. */
function formatDate(value: string): string | null {
  const match = value.match(/^(\d{3,4})-(\d{2})(?:-(\d{2}))?$/);
  if (!match) return null;
  const [, year, month, day] = match;
  const name = MONTHS[Number(month) - 1];
  if (!name) return null;
  if (!day) return `${name} ${year}`;
  if (month === '01' && day === '01') return year!;
  return `${Number(day)} ${name} ${year}`;
}

function cell(row: Row, col?: Column): string {
  const value = col ? row[col.name] : null;
  return value == null ? '' : String(value).trim();
}

function isIdColumn(col: Column): boolean {
  // A rank only restates the order the visual already shows.
  if (/(^id$|_id$|^id_|^rank(ing)?$|^position$)/i.test(col.name)) return true;
  // A TEXT primary key is usually the name itself.
  return !!col.pk && /int/i.test(col.type);
}

function isYearColumn(name: string, values: number[]): boolean {
  if (!/(year|founded|born|built|released|created|established|date|since)/i.test(name)) return false;
  return values.length > 0 && values.every((v) => Number.isInteger(v) && v > -5000 && v < 3000);
}

/** A year column, or whole numbers that all fall in recent centuries, like 1963. */
function isYearLike(col: Column, t: { numeric: Map<string, number[]> }): boolean {
  const values = t.numeric.get(col.name) ?? [];
  return isYearColumn(col.name, values) || (values.length > 0 && values.every((v) => Number.isInteger(v) && v >= 1500 && v <= 2100));
}

function isPercentColumn(name: string, values: number[]): boolean {
  if (/(percent|pct|share|ratio|_%)/i.test(name)) return true;
  const sum = values.reduce((a, b) => a + b, 0);
  return values.every((v) => v >= 0) && Math.abs(sum - 100) <= 1.5;
}

function numericValues(rows: Row[], col: Column): number[] | null {
  const values = rows.map((r) => r[col.name]).filter((v) => v != null && v !== '');
  const nums = values.map(toNumber);
  return values.length > 0 && nums.every((n) => n !== null) ? (nums as number[]) : null;
}

/** A round number of things for one icon to stand for. */
function iconUnit(max: number): number {
  const raw = max / MAX_ICONS;
  if (raw <= 1) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((step) => step * magnitude >= raw) ?? 10) * magnitude;
}

/** Fits a scale's ends to the values, preferring familiar ones like 0–10 or 0–100. */
function scaleRange(values: number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min >= 0) {
    for (const top of [1, 5, 10, 100]) if (max <= top) return [0, top];
  }
  return min === max ? [min - 1, max + 1] : [min, max];
}

/** A column named cheap_to_expensive names both ends of its axis. */
function axisOf(col: Column, range: [number, number]): InfographicAxis {
  const poles = col.name.split(/_to_|_vs_/i);
  if (poles.length === 2) return { low: humanize(poles[0]!), high: humanize(poles[1]!) };
  return { name: humanize(col.name), low: formatNumber(range[0]), high: formatNumber(range[1]) };
}

function position(value: number | null, [low, high]: [number, number]): number {
  return Math.min(1, Math.max(0, ((value ?? low) - low) / (high - low || 1)));
}

function requestedVisual(rows: Row[]): Visual | null {
  const raw = rows[0]?._visual ?? rows[0]?._chart_type;
  if (typeof raw !== 'string') return null;
  const name = raw.trim().toLowerCase();
  if ((VISUALS as readonly string[]).includes(name)) return name as Visual;
  return ALIASES[name] ?? null;
}

class TableReader {
  readonly title: string;
  readonly columns: Column[];
  readonly numeric = new Map<string, number[]>();

  constructor(
    readonly table: string,
    schema: Column[],
    readonly rows: Row[],
  ) {
    this.title = humanize(table);
    this.columns = schema.filter((c) => !c.name.startsWith('_') && !isIdColumn(c));
    for (const col of this.columns) {
      const values = numericValues(rows, col);
      if (values) this.numeric.set(col.name, values);
    }
  }

  isNumeric(col?: Column): boolean {
    return !!col && this.numeric.has(col.name);
  }

  measure(col?: Column): Measure | undefined {
    return col && this.numeric.has(col.name) ? { col, values: this.numeric.get(col.name)! } : undefined;
  }

  /** The first column of a kind, skipping the ones already given a role. */
  first(numeric: boolean, ...taken: Array<Column | undefined>): Column | undefined {
    return this.columns.find((c) => !taken.includes(c) && this.isNumeric(c) === numeric);
  }

  others(...taken: Array<Column | undefined>): Column[] {
    return this.columns.filter((c) => !taken.includes(c));
  }

  /** Text reads on its own; a bare number needs to say what it counts. */
  details(row: Row, cols: Column[]): InfographicStat[] {
    return cols
      .filter((c) => cell(row, c) !== '')
      .slice(0, MAX_DETAILS)
      .map((c) => {
        const n = toNumber(row[c.name]);
        if (n === null || isYearColumn(c.name, this.numeric.get(c.name) ?? [])) return { value: cell(row, c) };
        return { label: humanize(c.name), value: formatValue(row[c.name]) };
      });
  }

  icon(row: Row): string | undefined {
    return row._icon ? String(row._icon) : undefined;
  }

  design(kind: InfographicKind, parts: Partial<InfographicDesign> = {}): InfographicDesign {
    return {
      table: this.table,
      title: this.title,
      kind,
      measure: null,
      hero: null,
      stats: [],
      items: [],
      wide: false,
      ...parts,
    };
  }
}

// --- Visuals -------------------------------------------------------------
// Each reads its columns in order, as the prompt describes, and returns null
// when the table doesn't have what it needs.

const MAX_FIGURE_LENGTH = 16;

function figures(t: TableReader): InfographicDesign | null {
  const [label, value, ...rest] = t.columns;
  // label, value, unit and note at most; wider tables are records of things.
  if (!label || !value || rest.length > 2) return null;
  // A short third column is the value's unit, as in (Elevation, 8848, m).
  const unit = rest[0] && t.rows.every((row) => /^[^\s\d]{0,6}$/.test(cell(row, rest[0]))) ? rest.shift() : undefined;
  const note = rest[0];
  // Headline figures are numbers or short quantities, not prose or yes/no.
  const values = t.rows.map((row) => cell(row, value));
  const quantities = values.filter((v) => /\d/.test(v) && v.length <= MAX_FIGURE_LENGTH);
  if (quantities.length < Math.ceil(values.length / 2)) return null;
  return t.design('figures', {
    wide: true,
    items: t.rows.slice(0, MAX_FIGURES).map((row) => ({
      label: cell(row, label),
      value: toNumber(row[value.name]),
      display: [formatValue(row[value.name]), cell(row, unit)].filter(Boolean).join(' '),
      ratio: 1,
      details: [],
      note: cell(row, note) || undefined,
      icon: t.icon(row),
    })),
  });
}

function ranking(
  t: TableReader,
  label: Column,
  measure: Measure,
  rest: Column[],
  order: 'value' | 'given' = 'value',
): InfographicDesign {
  const name = measure.col.name;
  const percent = isPercentColumn(name, measure.values);
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  const rows = order === 'value'
    ? [...t.rows].sort((a, b) => (toNumber(b[name]) ?? -Infinity) - (toNumber(a[name]) ?? -Infinity))
    : t.rows;
  return t.design('ranking', {
    measure: humanize(name),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label) || '—',
        value,
        display: value === null ? '—' : percent ? `${formatNumber(value)}%` : formatValue(row[name]),
        ratio: Math.abs(value ?? 0) / max,
        details: t.details(row, rest),
        icon: t.icon(row),
      };
    }),
  });
}

function share(t: TableReader, label: Column, measure: Measure): InfographicDesign {
  const name = measure.col.name;
  const percent = isPercentColumn(name, measure.values);
  const sorted = [...t.rows]
    .map((row) => ({ label: cell(row, label) || '—', value: toNumber(row[name]) ?? 0 }))
    .sort((a, b) => b.value - a.value);
  // The long tail is folded into one slice.
  const shown = sorted.length > MAX_SHARE_ITEMS ? sorted.slice(0, MAX_SHARE_ITEMS - 1) : sorted;
  const rest = sorted.slice(shown.length);
  if (rest.length) shown.push({ label: 'Other', value: rest.reduce((sum, r) => sum + r.value, 0) });
  const total = shown.reduce((sum, r) => sum + r.value, 0) || 1;
  return t.design('share', {
    measure: percent ? null : humanize(name),
    items: shown.map((r) => ({
      label: r.label,
      value: r.value,
      display: percent ? `${formatNumber(r.value)}%` : formatNumber(r.value),
      ratio: r.value / total,
      details: [],
    })),
  });
}

function trend(t: TableReader, label: Column, measure: Measure): InfographicDesign {
  const name = measure.col.name;
  const rows = t.isNumeric(label)
    ? [...t.rows].sort((a, b) => toNumber(a[label.name])! - toNumber(b[label.name])!)
    : t.rows;
  const points = rows.map((row) => ({ label: cell(row, label), value: toNumber(row[name]) }));
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  const peak = points.reduce((best, p) => ((p.value ?? -Infinity) > (best.value ?? -Infinity) ? p : best), points[0]!);
  const first = points[0]?.value;
  const last = points.at(-1)?.value;
  const stats: InfographicStat[] = [];
  if (peak?.value != null) stats.push({ label: `Peak, ${peak.label}`, value: formatValue(peak.value) });
  if (first && last != null && points.length > 1) {
    const change = ((last - first) / Math.abs(first)) * 100;
    const sign = change > 0 ? '+' : change < 0 ? '−' : '';
    stats.push({ label: `Since ${points[0]!.label}`, value: `${sign}${formatNumber(Math.abs(Math.round(change)))}%` });
  }
  return t.design('trend', {
    measure: humanize(name),
    wide: points.length >= WIDE_TREND_ITEMS,
    stats,
    items: points.map((p) => ({
      label: p.label,
      value: p.value,
      display: p.value === null ? '—' : formatValue(p.value),
      ratio: Math.abs(p.value ?? 0) / max,
      details: [],
    })),
  });
}

function timeline(
  t: TableReader,
  when: Column,
  event: Column,
  rest: Column[],
  measure?: Measure,
): InfographicDesign {
  const years = t.numeric.get(when.name);
  const rows = years ? [...t.rows].sort((a, b) => toNumber(a[when.name])! - toNumber(b[when.name])!) : t.rows;
  const max = measure ? Math.max(...measure.values.map(Math.abs), 0) || 1 : 1;
  return t.design('timeline', {
    measure: measure ? humanize(measure.col.name) : null,
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = measure ? toNumber(row[measure.col.name]) : null;
      return {
        label: cell(row, event) || '—',
        value,
        display: formatDate(cell(row, when)) ?? formatValue(row[when.name]),
        ratio: measure ? Math.abs(value ?? 0) / max : 1,
        details: [
          ...(measure && value !== null ? [{ label: humanize(measure.col.name), value: formatValue(value) }] : []),
          ...t.details(row, rest.filter((c) => c !== measure?.col)),
        ].slice(0, MAX_DETAILS),
      };
    }),
  });
}

function steps(t: TableReader): InfographicDesign | null {
  // A leading step number orders the steps rather than being shown.
  const numbered = t.isNumeric(t.columns[0]) ? t.columns[0] : undefined;
  const [title, description, ...rest] = numbered ? t.columns.slice(1) : t.columns;
  if (!title) return null;
  const rows = numbered
    ? [...t.rows].sort((a, b) => toNumber(a[numbered.name])! - toNumber(b[numbered.name])!)
    : t.rows;
  return t.design('steps', {
    items: rows.slice(0, MAX_ITEMS).map((row) => ({
      label: cell(row, title),
      value: null,
      display: '',
      ratio: 1,
      note: cell(row, description) || undefined,
      details: t.details(row, rest),
      icon: t.icon(row),
    })),
  });
}

function versus(t: TableReader): InfographicDesign | null {
  const [attribute, ...subjects] = t.columns;
  if (!attribute || subjects.length < 2) return null;
  // Each row is a different attribute; repeats mean it's really a list of things.
  if (new Set(t.rows.map((row) => cell(row, attribute))).size < t.rows.length) return null;
  const compared = subjects.slice(0, 3);
  return t.design('versus', {
    subjects: compared.map((c) => humanize(c.name)),
    items: t.rows.slice(0, MAX_ITEMS).map((row) => {
      const values = compared.map((c) => toNumber(row[c.name]));
      const numeric = values.every((v) => v !== null);
      const max = Math.max(...values.map((v) => Math.abs(v ?? 0))) || 1;
      return {
        label: cell(row, attribute),
        value: null,
        display: '',
        ratio: 1,
        details: [],
        cells: compared.map((c, i) => ({
          display: formatValue(row[c.name]) || '—',
          ratio: numeric ? Math.abs(values[i]!) / max : null,
        })),
      };
    }),
  });
}

function scale(t: TableReader, label: Column, measure: Measure, note?: Column): InfographicDesign {
  const name = measure.col.name;
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  const rows = [...t.rows].sort((a, b) => (toNumber(b[name]) ?? 0) - (toNumber(a[name]) ?? 0));
  return t.design('scale', {
    measure: humanize(name),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label),
        value,
        display: formatValue(row[name]),
        // Circles are compared by area, so the diameter goes with the square root.
        ratio: Math.sqrt(Math.abs(value ?? 0) / max),
        note: cell(row, note) || undefined,
        details: [],
      };
    }),
  });
}

function isotype(t: TableReader, label: Column, measure: Measure, rest: Column[]): InfographicDesign {
  const name = measure.col.name;
  const max = Math.max(...measure.values, 0);
  const rows = [...t.rows].sort((a, b) => (toNumber(b[name]) ?? 0) - (toNumber(a[name]) ?? 0));
  return t.design('isotype', {
    measure: humanize(name),
    perIcon: iconUnit(max),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label),
        value,
        display: formatValue(row[name]),
        ratio: (value ?? 0) / (max || 1),
        details: t.details(row, rest),
        icon: t.icon(row),
      };
    }),
  });
}

function quote(t: TableReader, text: Column, speaker?: Column, context?: Column): InfographicDesign {
  return t.design('quote', {
    items: t.rows.slice(0, MAX_FIGURES).map((row) => ({
      label: cell(row, speaker),
      value: null,
      display: '',
      ratio: 1,
      note: cell(row, text),
      details: context && cell(row, context) ? [{ value: cell(row, context) }] : [],
    })),
  });
}

function profile(t: TableReader): InfographicDesign | null {
  const [fact, value] = t.columns;
  if (!fact || !value) return null;
  return t.design('profile', {
    items: t.rows.slice(0, MAX_ITEMS * 2).map((row) => ({
      label: cell(row, fact),
      value: toNumber(row[value.name]),
      display: formatValue(row[value.name]),
      ratio: 1,
      details: [],
    })),
  });
}

/** A single row reads best as a fact sheet of its columns. */
function profileOfRow(t: TableReader): InfographicDesign {
  const row = t.rows[0]!;
  const label = t.columns.find((c) => /^(name|title|label)$/i.test(c.name)) ?? t.first(false);
  return t.design('profile', {
    title: label ? cell(row, label) || t.title : t.title,
    measure: label && cell(row, label) ? t.title : null,
    items: t.others(label)
      .filter((c) => cell(row, c) !== '')
      .map((c) => ({ label: humanize(c.name), value: toNumber(row[c.name]), display: formatValue(row[c.name]), ratio: 1, details: [] })),
  });
}

function spectrum(t: TableReader): InfographicDesign | null {
  const measure = t.measure(t.first(true));
  const label = t.first(false) ?? t.others(measure?.col)[0];
  if (!measure || !label) return null;
  const range = scaleRange(measure.values);
  const note = t.first(false, label);
  const items = t.rows.slice(0, MAX_ITEMS).map((row) => {
    const value = toNumber(row[measure.col.name]);
    return {
      label: cell(row, label),
      value,
      display: formatValue(row[measure.col.name]),
      ratio: 1,
      x: position(value, range),
      note: cell(row, note) || undefined,
      details: [],
    };
  });
  return t.design('spectrum', { xAxis: axisOf(measure.col, range), items: items.sort((a, b) => a.x - b.x) });
}

function matrix(t: TableReader): InfographicDesign | null {
  const x = t.measure(t.first(true));
  const y = t.measure(t.first(true, x?.col));
  const label = t.first(false) ?? t.others(x?.col, y?.col)[0];
  if (!x || !y || !label) return null;
  const xRange = scaleRange(x.values);
  const yRange = scaleRange(y.values);
  return t.design('matrix', {
    xAxis: axisOf(x.col, xRange),
    yAxis: axisOf(y.col, yRange),
    items: t.rows.slice(0, MAX_ITEMS).map((row) => ({
      label: cell(row, label),
      value: null,
      display: '',
      ratio: 1,
      x: position(toNumber(row[x.col.name]), xRange),
      y: position(toNumber(row[y.col.name]), yRange),
      details: [],
    })),
  });
}

function glossary(t: TableReader, term: Column, definition: Column, rest: Column[]): InfographicDesign {
  return t.design('glossary', {
    items: t.rows.slice(0, MAX_ITEMS).map((row) => ({
      label: cell(row, term),
      value: null,
      display: '',
      ratio: 1,
      note: cell(row, definition) || undefined,
      details: t.details(row, rest),
      icon: t.icon(row),
    })),
  });
}

/** Builds the visual the model asked for, reading its columns in order. */
function requested(t: TableReader, visual: Visual): InfographicDesign | null {
  const label = t.first(false) ?? t.columns[0];
  // Years place things in time; they're rarely what a chart compares.
  const numbers = t.columns.filter((c) => c !== label && t.isNumeric(c));
  const measureCol = numbers.find((c) => !isYearLike(c, t));
  const measure = t.measure(measureCol);
  switch (visual) {
    case 'figures':
      return figures(t);
    case 'ranking':
      return label && measure ? ranking(t, label, measure, t.others(label, measure.col)) : null;
    case 'share':
      return label && measure ? share(t, label, measure) : null;
    case 'trend': {
      const x = t.columns[0];
      const y = t.measure(t.first(true, x));
      // A trend runs over periods; anything else is better compared as a ranking.
      const periods = x && t.rows.every((row) => t.isNumeric(x) || DATE_LIKE.test(cell(row, x)) || PERIOD.test(cell(row, x)));
      return x && y && periods && t.rows.length >= MIN_TREND_POINTS ? trend(t, x, y) : null;
    }
    case 'timeline': {
      // The date usually comes first, but take whichever column holds dates.
      const when = t.columns.find((c) => t.rows.every((row) => DATE_LIKE.test(cell(row, c))));
      const [event, ...rest] = t.others(when);
      return when && event ? timeline(t, when, event, rest) : null;
    }
    case 'steps':
      return steps(t);
    case 'versus':
      return versus(t);
    case 'scale':
      return label && measure ? scale(t, label, measure, t.first(false, label)) : null;
    case 'isotype':
      return label && measure ? isotype(t, label, measure, t.others(label, measure.col)) : null;
    case 'quote': {
      const [text, speaker, context] = t.columns;
      return text ? quote(t, text, speaker, context) : null;
    }
    case 'profile':
      if (t.rows.length === 1 && t.columns.length > 2) return profileOfRow(t);
      // Many columns over several rows is a list of things, not one fact sheet.
      return t.columns.length <= 3 ? profile(t) : null;
    case 'spectrum':
      return spectrum(t);
    case 'matrix':
      return matrix(t);
    case 'glossary': {
      const [term, definition, ...rest] = t.columns;
      return term && definition ? glossary(t, term, definition, rest) : null;
    }
  }
}

const PERIOD = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mon|tue|wed|thu|fri|sat|sun|q[1-4]|week|day|month|year|h[12])/i;
const MIN_TREND_POINTS = 3;
const DATE_LIKE = /^(c\.\s*)?-?\d{1,4}(\s*(BC|BCE|AD|CE))?$|\b\d{3,4}\b/i;
const SIZE_MEASURE = /(diameter|radius|size|area|mass|weight|height|length|volume|width)/i;
const FACT_COLUMN = /^(fact|attribute|property|key|metric|stat|feature|field|characteristic|aspect)s?$/i;
const STEP_COLUMN = /^(step|stage|phase)s?(_?(number|no|num|order))?$|^order$/i;
const LONG_TEXT = 50;

/** Picks a visual from the shape of the data when the model didn't choose one. */
function inferred(t: TableReader, foreignKeyColumns: Set<string>): InfographicDesign {
  const columns = t.columns.filter((c) => !foreignKeyColumns.has(c.name));
  const nonEmpty = (col: Column) => t.rows.map((r) => cell(r, col)).filter(Boolean);
  const averageLength = (col: Column) => {
    const values = nonEmpty(col);
    return values.reduce((sum, v) => sum + v.length, 0) / (values.length || 1);
  };

  if (t.rows.length === 1 && t.columns.length > 2) return profileOfRow(t);

  const quoteCol = t.columns.find((c) => /^(quote|quotation|saying)s?$/i.test(c.name));
  if (quoteCol) {
    const speaker = t.columns.find((c) => c !== quoteCol && !t.isNumeric(c));
    return quote(t, quoteCol, speaker, t.first(false, quoteCol, speaker));
  }
  if (t.columns[1] && FACT_COLUMN.test(t.columns[0]!.name)) return profile(t)!;
  if (t.columns.some((c) => STEP_COLUMN.test(c.name))) return steps(t)!;

  const numeric = columns.filter((c) => t.isNumeric(c)).map((c) => t.measure(c)!);
  const text = columns.filter((c) => !t.isNumeric(c));
  const yearCol = numeric.find(({ col, values }) => isYearColumn(col.name, values));
  const measures = numeric.filter((n) => n !== yearCol);

  // The label is the most distinctive text column, preferring names.
  const labelCol =
    text.find((c) => /^(name|title|label)$/i.test(c.name)) ??
    text.find((c) => new Set(nonEmpty(c)).size === t.rows.length) ??
    text[0] ??
    t.columns[0];
  const rest = (...taken: Array<Column | undefined>) => columns.filter((c) => c !== labelCol && !taken.includes(c));

  const measure = measures[0];
  if (measure && labelCol) {
    const name = measure.col.name;
    const percent = isPercentColumn(name, measure.values);
    // Only percentages are safely parts of a whole.
    if (percent && measure.values.every((v) => v >= 0) && t.rows.length >= 2 && t.rows.length <= MAX_SHARE_ITEMS) {
      return share(t, labelCol, measure);
    }
    // Sizes are compared, even when each thing also has a year.
    if (yearCol && !SIZE_MEASURE.test(name)) {
      // A series by year with no names of its own is a trend; named events are a timeline.
      if (labelCol === yearCol.col || !text.length) return trend(t, yearCol.col, measure);
      return timeline(t, yearCol.col, labelCol, rest(yearCol.col), measure);
    }
    const min = Math.min(...measure.values);
    if (SIZE_MEASURE.test(name) && min > 0 && Math.max(...measure.values) / min >= 5 && t.rows.length <= 10) {
      return scale(t, labelCol, measure);
    }
    return ranking(t, labelCol, measure, rest(measure.col));
  }

  if (yearCol && labelCol && labelCol !== yearCol.col) {
    return timeline(t, yearCol.col, labelCol, rest(yearCol.col));
  }

  const longText = text.find((c) => c !== labelCol && averageLength(c) > LONG_TEXT);
  if (longText && labelCol) return glossary(t, labelCol, longText, rest(longText));

  // A low-cardinality text column with no measure becomes a tally.
  const categoryCol = text.find((c) => {
    if (c === labelCol) return false;
    const distinct = new Set(nonEmpty(c)).size;
    return distinct >= 2 && distinct <= 8 && distinct < t.rows.length;
  });
  if (categoryCol) {
    const members = new Map<string, string[]>();
    for (const row of t.rows) {
      const group = cell(row, categoryCol);
      if (group) members.set(group, [...(members.get(group) ?? []), cell(row, labelCol) || '—']);
    }
    const sorted = [...members.entries()].sort((a, b) => b[1].length - a[1].length);
    const max = sorted[0]?.[1].length ?? 1;
    return t.design('breakdown', {
      measure: humanize(categoryCol.name),
      perIcon: iconUnit(max),
      items: sorted.map(([label, names]) => ({
        label,
        value: names.length,
        display: String(names.length),
        ratio: names.length / max,
        details: names.map((value) => ({ value })),
      })),
    });
  }

  return t.design('cards', {
    items: t.rows.slice(0, MAX_ITEMS).map((row) => ({
      label: cell(row, labelCol) || '—',
      value: null,
      display: '',
      ratio: 1,
      details: t.details(row, rest()),
    })),
  });
}

export function designInfographic(
  table: string,
  schema: Column[],
  rows: Row[],
  foreignKeyColumns: Set<string>,
): InfographicDesign {
  const t = new TableReader(table, schema, rows);
  const visual = requestedVisual(rows);
  return (visual && t.columns.length ? requested(t, visual) : null) ?? inferred(t, foreignKeyColumns);
}
