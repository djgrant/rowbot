// Turns a table into an infographic design: picks which columns carry the
// story and which visual best tells it. The model can choose the visual with a
// _visual column; otherwise it's inferred from the data.

export const VISUALS = [
  'figures',
  'ranking',
  'share',
  'trend',
  'timeline',
  'spans',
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
  gantt: 'spans',
  lifespan: 'spans',
  lifespans: 'spans',
  periods: 'spans',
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
  /** One per subject, for versus; one per series, for a trend of several measures. */
  cells?: InfographicCell[];
  /** Where a span starts and ends along the axis, 0–1. */
  start?: number;
  end?: number;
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
  /** The subjects of a versus, or the measures of a trend with several. */
  subjects?: string[];
  /** Positions such as chart peaks, where 1 is best and bars would mislead. */
  ordinal?: boolean;
  /** How far up a trend's plot zero sits, 0–1, when some values are negative. */
  baseline?: number;
  /** The first and last years on a spans axis. */
  range?: [string, string];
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

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

export function formatNumber(n: number): string {
  const abs = Math.abs(n);
  // Astronomical numbers read best in powers of ten: 1.02 × 10²⁶.
  if (abs >= 1e15) {
    const exponent = Math.floor(Math.log10(abs));
    const power = [...String(exponent)].map((d) => SUPERSCRIPTS[Number(d)]).join('');
    return `${+(n / 10 ** exponent).toFixed(2)} × 10${power}`;
  }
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

const MONTH_NAMES = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\b/i;

/** Reads the year a date-like value falls in: 1789, '1970s', '15th century', '44 BC', '14 July 1789'. */
export function parseYear(value: unknown): number | null {
  if (typeof value === 'number') return Number.isInteger(value) && value > -10000 && value < 3000 ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const era = /\b(BC|BCE)\b/i.test(text) ? -1 : 1;
  const century = text.match(/^(?:early |mid-?|late )?(\d{1,2})(?:st|nd|rd|th)[ -]century/i);
  if (century) return era * ((Number(century[1]) - 1) * 100 + 50);
  const iso = text.match(/^(-?\d{1,4})-\d{2}(-\d{2})?$/);
  if (iso) return Number(iso[1]);
  // A range such as 1914–1918 or 2040-2045 is placed at its start.
  const range = text.match(/^(\d{3,4})\s*[-–]\s*\d{2,4}$/);
  if (range) return Number(range[1]);
  const plain = text.match(/^(?:c\.\s*|ca\.\s*|circa\s+)?(-?\d{1,4})s?(?:\s*(?:BC|BCE|AD|CE))?$/i);
  if (plain) return era * Number(plain[1]);
  // A written date such as 14 July 1789 or July 1789.
  const written = MONTH_NAMES.test(text) && text.match(/\b(\d{3,4})\b/);
  if (written) return era * Number(written[1]);
  return null;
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
  const named =
    // 'years' is a duration, as in reign_years.
    /(year(?!s)|founded|born|birth|died|death|built|released|created|established|date|since|began|ended|opened|discovered|launched|introduced|appeared)/i.test(name) ||
    /(^|_)(start|end|from|to|until)(_|$)/i.test(name);
  // Flags and small counts, like died_in_office = 1, aren't years.
  if (!named || !values.some((v) => Math.abs(v) >= 100)) return false;
  return values.length > 0 && values.every((v) => Number.isInteger(v) && v > -5000 && v < 3000);
}

/** Names of quantities that can happen to fall between 1500 and 2100, like 1850 calories. */
const QUANTITY = /(calori|kcal|count|total|number|amount|price|cost|height|length|weight|mass|distance|population|sales|revenue|score|per_|_[a-z]{1,3}$)/i;

function looksLikeYears(name: string, values: number[]): boolean {
  if (isYearColumn(name, values)) return true;
  return !QUANTITY.test(name) && values.length > 0 && values.every((v) => Number.isInteger(v) && v >= 1000 && v <= 2100);
}

/** A year column, or whole numbers that all fall in recent centuries, like 1963. */
function isYearLike(col: Column, t: { numeric: Map<string, number[]> }): boolean {
  return looksLikeYears(col.name, t.numeric.get(col.name) ?? []);
}

/** Every filled value reads as a date or year. */
function isDateColumn(col: Column, rows: Row[]): boolean {
  const values = rows.map((row) => cell(row, col)).filter(Boolean);
  if (!values.length) return false;
  if (values.every((v) => toNumber(v) !== null)) {
    // Bare numbers are dates only when they look like years.
    return looksLikeYears(col.name, values.map((v) => toNumber(v)!));
  }
  return values.every((v) => parseYear(v) !== null);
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

  /** Columns of dates or years. */
  dates(): Column[] {
    return this.columns.filter((c) => isDateColumn(c, this.rows));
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
const ORDINAL = /(^|_)(rank|ranking|position|place|placing|peak|chart)(_|$)/i;

function figures(t: TableReader): InfographicDesign | null {
  const [label, value, ...rest] = t.columns;
  // label, value, unit and note at most; wider tables are records of things.
  if (!label || !value || rest.length > 2) return null;
  // A short third column is the value's unit, as in (Elevation, 8848, m) or (Population, 8.3, billion).
  const unit = rest[0] && t.rows.every((row) => /^[^\s\d]{0,10}$/.test(cell(row, rest[0]))) ? rest.shift() : undefined;
  const note = rest[0];
  // Headline figures are numbers or short quantities, not prose or yes/no.
  const values = t.rows.map((row) => cell(row, value));
  const quantities = values.filter((v) => /\d/.test(v) && v.length <= MAX_FIGURE_LENGTH);
  if (quantities.length < Math.ceil(values.length / 2)) return null;
  return t.design('figures', {
    wide: true,
    items: t.rows.filter((row) => cell(row, value) !== '').slice(0, MAX_FIGURES).map((row) => ({
      label: cell(row, label),
      value: toNumber(row[value.name]),
      display: [formatDate(cell(row, value)) ?? formatValue(row[value.name]), cell(row, unit)].filter(Boolean).join(' '),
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
  const ordinal = ORDINAL.test(name);
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  // A chart position of 1 is the best, so positions run low to high.
  const direction = ordinal ? -1 : 1;
  const rows = order === 'value'
    ? [...t.rows].sort((a, b) => direction * ((toNumber(b[name]) ?? -direction * Infinity) - (toNumber(a[name]) ?? -direction * Infinity)))
    : t.rows;
  return t.design('ranking', {
    ordinal,
    measure: humanize(name),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label) || '—',
        value,
        display: value === null ? '—' : percent ? `${formatNumber(value)}%` : ordinal ? `#${value}` : formatValue(row[name]),
        ratio: ordinal ? 0 : Math.abs(value ?? 0) / max,
        details: t.details(row, rest),
        icon: t.icon(row),
      };
    }),
  });
}

/** Percentages up to 100, or whole counts, can be parts of a whole; rates and averages can't. */
function isWhole(measure: Measure): boolean {
  if (measure.values.some((v) => v < 0)) return false;
  const sum = measure.values.reduce((a, b) => a + b, 0);
  // Percentages far short of 100 are rates, like growth per year, not slices.
  if (isPercentColumn(measure.col.name, measure.values)) return sum >= 80 && sum <= 101.5;
  return measure.values.every(Number.isInteger);
}

function share(t: TableReader, label: Column, measure: Measure): InfographicDesign {
  const name = measure.col.name;
  const percent = isPercentColumn(name, measure.values);
  const sorted = [...t.rows]
    .map((row) => ({ label: cell(row, label) || '—', value: toNumber(row[name]) ?? 0 }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  // Percentages short of 100 leave a remainder the table didn't name.
  const named = sorted.reduce((sum, r) => sum + r.value, 0);
  if (percent && named < 97) sorted.push({ label: 'Other', value: 100 - named });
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

const MAX_SERIES = 3;

function trend(t: TableReader, label: Column, measure: Measure, others: Measure[] = []): InfographicDesign {
  const name = measure.col.name;
  const years = t.rows.map((row) => parseYear(row[label.name]));
  const rows = years.every((y) => y !== null)
    ? [...t.rows].sort((a, b) => parseYear(a[label.name])! - parseYear(b[label.name])!)
    : t.rows;
  const series = [measure, ...others].slice(0, MAX_SERIES);
  // Bars run up from zero, and down from it when values are negative.
  const all = series.flatMap((m) => m.values);
  const top = Math.max(...all, 0);
  const bottom = Math.min(...all, 0);
  const span = top - bottom || 1;
  const baseline = -bottom / span;
  if (series.length > 1) {
    // Several measures share one scale, so they're drawn side by side in each period.
    const max = span;
    return t.design('trend', {
      baseline,
      subjects: series.map((m) => humanize(m.col.name)),
      wide: rows.length * series.length >= WIDE_TREND_ITEMS,
      items: rows.map((row) => ({
        label: formatDate(cell(row, label)) ?? cell(row, label),
        value: null,
        display: '',
        ratio: 1,
        details: [],
        cells: series.map((m) => {
          const value = toNumber(row[m.col.name]);
          return { display: value === null ? '—' : formatValue(row[m.col.name]), ratio: (value ?? 0) / max };
        }),
      })),
    });
  }
  const points = rows.map((row) => ({ label: formatDate(cell(row, label)) ?? cell(row, label), value: toNumber(row[name]) }));
  const max = span;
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
    baseline,
    measure: humanize(name),
    wide: points.length >= WIDE_TREND_ITEMS,
    stats,
    items: points.map((p) => ({
      label: p.label,
      value: p.value,
      display: p.value === null ? '—' : formatValue(p.value),
      ratio: (p.value ?? 0) / max,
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
  const dated = t.rows.every((row) => parseYear(row[when.name]) !== null);
  // Written dates sort by their year; the model's order breaks ties, which keeps months in order.
  const rows = dated ? [...t.rows].sort((a, b) => parseYear(a[when.name])! - parseYear(b[when.name])!) : t.rows;
  return t.design('timeline', {
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = measure ? toNumber(row[measure.col.name]) : null;
      return {
        label: cell(row, event) || '—',
        value,
        display: formatDate(cell(row, when)) ?? formatValue(row[when.name]),
        ratio: 1,
        details: [
          ...(measure && value !== null ? [{ label: humanize(measure.col.name), value: formatValue(value) }] : []),
          ...t.details(row, rest.filter((c) => c !== measure?.col)),
        ].slice(0, MAX_DETAILS),
      };
    }),
  });
}

/** Periods drawn as bars along one shared run of years: reigns, lifespans, wars. */
function spans(t: TableReader, label: Column, from: Column, to: Column, rest: Column[]): InfographicDesign | null {
  const periods = t.rows.map((row) => ({ row, start: parseYear(row[from.name]), end: parseYear(row[to.name]) }));
  if (periods.some((p) => p.start === null || (p.end !== null && p.end < p.start!))) return null;
  const first = Math.min(...periods.map((p) => p.start!));
  const last = Math.max(...periods.map((p) => p.end ?? p.start!));
  const length = last - first || 1;
  const sorted = [...periods].sort((a, b) => a.start! - b.start!);
  return t.design('spans', {
    range: [formatYear(first), formatYear(last)],
    items: sorted.slice(0, MAX_ITEMS).map(({ row, start, end }) => ({
      label: cell(row, label) || '—',
      value: null,
      display: end === null ? `${formatYear(start!)}–` : end === start ? formatYear(start!) : `${formatYear(start!)}–${formatYear(end)}`,
      ratio: 1,
      start: (start! - first) / length,
      end: ((end ?? start!) - first) / length,
      details: t.details(row, rest),
      icon: t.icon(row),
    })),
  });
}

function formatYear(year: number): string {
  return year < 0 ? `${-year} BC` : String(year);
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
  // One numeric attribute across the subjects is a ranking of them.
  if (t.rows.length === 1 && subjects.every((c) => t.isNumeric(c))) return rankSubjects(t, attribute, subjects);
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

/** Turns a one-row comparison sideways, so each subject is ranked on the attribute. */
function rankSubjects(t: TableReader, attribute: Column, subjects: Column[]): InfographicDesign {
  const row = t.rows[0]!;
  const values = subjects.map((c) => toNumber(row[c.name]) ?? 0);
  const max = Math.max(...values.map(Math.abs), 0) || 1;
  return t.design('ranking', {
    measure: cell(row, attribute),
    items: subjects
      .map((c, i) => ({ label: humanize(c.name), value: values[i]!, display: formatValue(row[c.name]), ratio: Math.abs(values[i]!) / max, details: [] }))
      .sort((a, b) => b.value - a.value),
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
  // Values in different units, as in (Moons, 95) and (Day length (hours), 10), can't share one axis.
  if (['ranking', 'share', 'trend', 'isotype', 'scale'].includes(visual) && label && hasMixedUnits(t, label)) return figures(t);
  switch (visual) {
    case 'figures':
      // Figures for a run of years are one quantity changing over time.
      if (label && isPeriodColumn(t, label) && t.columns.length >= 2) return periodTrend(t) ?? figures(t);
      return figures(t);
    case 'ranking':
      // Ranked by year, the rows are really a series over time.
      if (label && isPeriodColumn(t, label)) return periodTrend(t) ?? (measure ? ranking(t, label, measure, t.others(label, measure.col), 'given') : null);
      return label && measure ? ranking(t, label, measure, t.others(label, measure.col)) : null;
    case 'share':
      if (!label || !measure) return null;
      if (isPeriodColumn(t, label) && !isWhole(measure)) return periodTrend(t) ?? ranking(t, label, measure, t.others(label, measure.col), 'given');
      return isWhole(measure) ? share(t, label, measure) : ranking(t, label, measure, t.others(label, measure.col));
    case 'trend':
      return periodTrend(t);
    case 'timeline':
    case 'spans': {
      // The date usually comes first, but take whichever columns hold dates.
      const dates = t.dates();
      const [event, ...rest] = t.others(...dates);
      // A start and an end make each row a period rather than a moment.
      if (dates.length >= 2 && event && t.rows.length >= 2) {
        const periods = spans(t, event, dates[0]!, dates[1]!, t.others(event, dates[0], dates[1]));
        if (periods) return periods;
      }
      return dates[0] && event ? timeline(t, dates[0], event, rest) : null;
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

/** One quantity, or a few, over periods of time; anything else is better compared as a ranking. */
function periodTrend(t: TableReader): InfographicDesign | null {
  const x = t.columns[0];
  if (!x || t.rows.length < MIN_TREND_POINTS) return null;
  const labels = t.rows.map((row) => cell(row, x));
  // Repeated periods are separate things that happen to share a date.
  if (new Set(labels).size < labels.length) return null;
  if (!labels.every((v) => parseYear(v) !== null || PERIOD.test(v) || toNumber(v) !== null)) return null;
  const numbers = t.columns.filter((c) => c !== x && t.isNumeric(c));
  const quantities = numbers.filter((c) => !isYearLike(c, t));
  const measures = (quantities.length ? quantities : numbers).map((c) => t.measure(c)!);
  return measures[0] ? trend(t, x, measures[0], measures.slice(1)) : null;
}

/** Every label is a year, a date or a named period. */
function isPeriodColumn(t: TableReader, col: Column): boolean {
  return t.rows.every((row) => {
    const v = cell(row, col);
    return parseYear(v) !== null || PERIOD.test(v);
  });
}

/** Each label names its own unit, and they differ: (Moons), (Day length (hours)). */
function hasMixedUnits(t: TableReader, label: Column): boolean {
  const units = t.rows.map((row) => cell(row, label).match(/\(([^()]+)\)\s*$/)?.[1]?.toLowerCase().trim());
  return units.filter(Boolean).length >= 2 && new Set(units).size > 1;
}

const PERIOD =
  /^((jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?|january|february|march|april|may|june|july|august|september|october|november|december|(mon|tues|wednes|thurs|fri|satur|sun)day|mon|tue|wed|thu|fri|sat|sun|q[1-4]|h[12]|(week|day|month|year|quarter)\s*\d+)(\s+\d{2,4})?$/i;
const MIN_TREND_POINTS = 3;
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

  const dates = t.dates().filter((c) => columns.includes(c));
  const numeric = columns.filter((c) => t.isNumeric(c)).map((c) => t.measure(c)!);
  const text = columns.filter((c) => !t.isNumeric(c) && !dates.includes(c));
  // Born and died, or started and ended: each row is a period.
  if (dates.length >= 2 && text[0]) {
    const periods = spans(t, text[0], dates[0]!, dates[1]!, t.others(text[0], dates[0], dates[1]));
    if (periods) return periods;
  }
  const yearCol = numeric.find(({ col, values }) => isYearColumn(col.name, values));
  // Other years, like a death year, are dates rather than quantities.
  const measures = numeric.filter((n) => n !== yearCol && !isYearLike(n.col, t));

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
    if (hasMixedUnits(t, labelCol)) return figures(t) ?? profile(t)!;
    // Only percentages are safely parts of a whole.
    if (percent && isWhole(measure) && t.rows.length >= 2 && t.rows.length <= MAX_SHARE_ITEMS) {
      return share(t, labelCol, measure);
    }
    // Sizes are compared, even when each thing also has a year.
    if (yearCol && !SIZE_MEASURE.test(name)) {
      // A series by year with no names of its own is a trend; named events are a timeline.
      if ((labelCol === yearCol.col || !text.length) && t.rows.length >= MIN_TREND_POINTS) {
        return trend(t, yearCol.col, measure, measures.slice(1));
      }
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
