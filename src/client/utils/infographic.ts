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

/** Tables the infographic draws, made by querying the base tables; the table view shows the rest. */
export const PANEL_PREFIX = 'panel_';
export const isPanel = (table: string) => table.startsWith(PANEL_PREFIX);
export type InfographicKind = Visual | 'breakdown' | 'cards' | 'network' | 'grid';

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
  value?: number | null;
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
  /** A line under the title saying what's measured, written by the model. */
  subtitle?: string;
  /** The unit of the measure, for labelling a chart's axis. */
  unit?: Unit;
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
  /** Round years along a spans axis, placed 0–1. */
  ticks?: Array<{ at: number; label: string }>;
  /** How many things one icon stands for. */
  perIcon?: number;
  /** The narrowest width the visual reads at, for ones laid out like a table. */
  minWidth?: number;
  /** The tables a design is drawn from, when it joins several. */
  sources?: string[];
  /** Kinds of thing, in the order a network lays them out left to right. */
  layers?: RelationLayer[];
  /** links[i] joins layers[i] to layers[i + 1]. */
  links?: RelationLink[][];
}

export interface RelationNode {
  key: string;
  label: string;
  /** What the thing is, from its own table. */
  note?: string;
}

export interface RelationLayer {
  name: string;
  nodes: RelationNode[];
}

export interface RelationLink {
  from: string;
  to: string;
  /** A kind of link, such as read or write, when the link table names one. */
  label?: string;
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

/** Words written in capitals or with a capital inside, wherever they fall in a name. */
const CASED = new Map(
  [
    'GDP', 'UK', 'US', 'USA', 'EU', 'UN', 'NATO', 'AI', 'CEO', 'CPI', 'CPIH', 'RPI', 'RPIX', 'HICP', 'IMF', 'NASA', 'FIFA',
    'NBA', 'NFL', 'BBC', 'CO2', 'EV', 'EVs', 'OS', 'API', 'SQL', 'GB', 'TB', 'TV', 'UEFA', 'OPEC', 'WHO', 'NHS', 'FBI', 'CIA',
    'iPhone', 'iPad', 'iOS', 'macOS', 'YouTube', 'TikTok', 'OpenAI', 'ChatGPT', 'LinkedIn', 'GitHub', 'PlayStation', 'eBay',
  ].map((w) => [w.toLowerCase(), w]),
);

/** Units a column name can end with, as in height_m, gdp_usd_bn or speed_km_s. */
const CURRENCIES: Record<string, string> = { usd: '$', dollar: '$', dollars: '$', gbp: '£', pounds: '£', eur: '€', euros: '€', jpy: '¥', yen: '¥', inr: '₹' };
const SCALES: Record<string, number> = {
  thousand: 1e3, thousands: 1e3, k: 1e3,
  million: 1e6, millions: 1e6, mn: 1e6, mil: 1e6,
  billion: 1e9, billions: 1e9, bn: 1e9,
  trillion: 1e12, trillions: 1e12, tn: 1e12,
};
/** A bare m or b is a multiplier only beside a currency; on its own m is metres. */
const CURRENCY_SCALES: Record<string, number> = { m: 1e6, b: 1e9, t: 1e12 };
const SUFFIXES: Record<string, string> = {
  pct: '%', percent: '%', percentage: '%',
  km: 'km', m: 'm', cm: 'cm', mm: 'mm', mi: 'miles', miles: 'miles', ft: 'ft', au: 'AU', ly: 'light years',
  km2: 'km²', sqkm: 'km²', kg: 'kg', g: 'g', tonnes: 'tonnes', tons: 'tons', lbs: 'lb',
  twh: 'TWh', gwh: 'GWh', mwh: 'MWh', kwh: 'kWh', gw: 'GW', mw: 'MW', kw: 'kW', pwh: 'PWh', mtoe: 'Mtoe', ej: 'EJ', mt: 'Mt', gt: 'Gt',
  deg: '°', degrees: '°',
  kmh: 'km/h', kph: 'km/h', mph: 'mph', ms: 'ms', s: 's', seconds: 's', minutes: 'min', mins: 'min', hours: 'hours', hrs: 'hours',
  days: 'days', years: 'years', yrs: 'years', c: '°C', celsius: '°C', f: '°F', fahrenheit: '°F',
};
const PAIRED_SUFFIXES: Record<string, string> = {
  km_s: 'km/s', m_s: 'm/s', m_s2: 'm/s²', g_cm3: 'g/cm³', kg_m3: 'kg/m³', sq_km: 'km²', sq_mi: 'sq miles', km_h: 'km/h', light_years: 'light years',
};

export interface Unit {
  /** A currency symbol written before the number. */
  prefix: string;
  /** A unit written after it, like km or TWh. */
  suffix: string;
  /** What each stored number is worth, as in gdp_usd_bn = 1e9. */
  scale: number;
  percent: boolean;
}

const NO_UNIT: Unit = { prefix: '', suffix: '', scale: 1, percent: false };

const hasUnit = (u: Unit) => !!(u.prefix || u.suffix || u.percent || u.scale !== 1);

/** Splits a column name into what it measures and the unit it's in. */
export function parseUnit(name: string): { base: string; unit: Unit } {
  const tokens = name.replace(/^_+/, '').replace(/([a-z])([A-Z])/g, '$1_$2').split(/[_\s-]+/).filter(Boolean);
  const unit = { ...NO_UNIT };
  let seen = false;
  const lower = (t: string) => t.toLowerCase();
  const currencyNear = () => tokens.some((t) => CURRENCIES[lower(t)] || /^[mbt](usd|gbp|eur)$|^(usd|gbp|eur)[mbt]$/i.test(t));
  while (tokens.length > 1) {
    const last = lower(tokens.at(-1)!);
    const pair = `${lower(tokens.at(-2)!)}_${last}`;
    if (PAIRED_SUFFIXES[pair] && !unit.suffix) {
      unit.suffix = PAIRED_SUFFIXES[pair]!;
      tokens.splice(-2);
    } else if (/^[mbt](usd|gbp|eur)$|^(usd|gbp|eur)(m|bn|b|tn|t)$/.test(last)) {
      // Compounds such as musd or usdbn.
      const currency = last.match(/usd|gbp|eur/)![0];
      unit.prefix = CURRENCIES[currency]!;
      unit.scale *= SCALES[last.replace(currency, '')] ?? CURRENCY_SCALES[last.replace(currency, '')] ?? 1;
      tokens.pop();
    } else if (CURRENCIES[last] && !unit.prefix) {
      unit.prefix = CURRENCIES[last]!;
      tokens.pop();
    } else if (SCALES[last] && unit.scale === 1) {
      unit.scale = SCALES[last]!;
      tokens.pop();
    } else if (CURRENCY_SCALES[last] && unit.scale === 1 && (unit.prefix || currencyNear())) {
      unit.scale = CURRENCY_SCALES[last]!;
      tokens.pop();
    } else if (SUFFIXES[last] && !unit.suffix && !unit.percent && !seen) {
      // Only the first unit read from the end counts: in speed_m_per_s it's the whole phrase.
      if (SUFFIXES[last] === '%') unit.percent = true;
      else unit.suffix = SUFFIXES[last]!;
      tokens.pop();
    } else if (last === 'in' || last === 'per' || last === 'intl') {
      tokens.pop();
    } else {
      break;
    }
    seen = true;
  }
  return { base: tokens.join(' '), unit };
}

function caseWord(word: string, first: boolean): string {
  const known = CASED.get(word.toLowerCase());
  if (known) return known;
  if (!first && ROMAN.test(word)) return word.toUpperCase();
  // Words the name already capitalises, like Tudor or Henry, keep their capital.
  if (/^[A-Z]/.test(word) && !first) return word;
  return first ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : word.toLowerCase();
}

/** A column or table name as a phrase in sentence case: gdp_nominal_ranking → GDP nominal ranking. */
export function sentence(name: string): string {
  const words = name.replace(/^_+/, '').replace(/([a-z])([A-Z])/g, '$1 $2').split(/[_\s-]+/).filter(Boolean);
  return words.map((w, i) => caseWord(w, i === 0)).join(' ');
}

const ROMAN = /^(i{1,3}|iv|vi{0,3}|ix|xi{0,3}|xiv|xv)$/i;

/** A name as a title, for things such as the subjects of a versus: pixel_9 → Pixel 9, henry_viii → Henry VIII. */
export function humanize(name: string): string {
  return name
    .replace(/^_+/, '')
    .split(/[_\s-]+/)
    .filter(Boolean)
    .flatMap((w) => (CASED.has(w.toLowerCase()) ? [w] : w.split(/(?<=[a-z]{3})(?=\d)/i)))
    .map((w, i) => CASED.get(w.toLowerCase()) ?? (i > 0 && ROMAN.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** A measure's name without its unit: generation_twh → Generation. */
function measureName(name: string): string {
  return sentence(parseUnit(name).base);
}

/** Stand-ins the model writes for a value it doesn't have. */
const MISSING = /^(null|none|n\/?a|unknown|not specified|not available|tbd|tba|-|—|–)$/i;

function isMissing(value: unknown): boolean {
  return value == null || (typeof value === 'string' && (value.trim() === '' || MISSING.test(value.trim())));
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[,\s$€£%]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

const SUPERSCRIPTS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** Digits to show: whole numbers from 100 up, one decimal below that, two below 10. */
function plain(n: number): string {
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return n.toLocaleString('en-GB', { maximumFractionDigits: digits });
}

/** Numbers as a newspaper writes them: 4,536, 1.4bn, $32.6tn, 1.9 × 10²⁷. */
export function formatNumber(n: number, words = false): string {
  const abs = Math.abs(n);
  // Astronomical numbers read best in powers of ten: 1.02 × 10²⁶.
  if (abs >= 1e15) {
    const exponent = Math.floor(Math.log10(abs));
    const power = [...String(exponent)].map((d) => SUPERSCRIPTS[Number(d)]).join('');
    return `${+(n / 10 ** exponent).toFixed(2)} × 10${power}`;
  }
  // Beside a unit such as km, '1.5m km' would be ambiguous, so the scale is spelt out.
  const short = (value: number, word: string, abbr: string) => `${+value.toFixed(value >= 100 ? 0 : 1)}${words ? ` ${word}` : abbr}`;
  if (abs >= 1e12) return short(n / 1e12, 'trillion', 'tn');
  if (abs >= 1e9) return short(n / 1e9, 'billion', 'bn');
  if (abs >= 1e6) return short(n / 1e6, 'million', 'm');
  return plain(n);
}

/** A number in its unit, as in $32.6tn, 34.4% or 10,587 TWh. The unit can be left to the first row. */
export function formatMeasure(n: number, unit: Unit, withSuffix = true): string {
  const value = n * unit.scale;
  if (unit.percent) return `${plain(value)}%`;
  const sign = value < 0 ? '−' : '';
  const body = formatNumber(Math.abs(value), !!unit.suffix);
  const suffix = unit.suffix && withSuffix ? (unit.suffix.startsWith('°') ? unit.suffix : ` ${unit.suffix}`) : '';
  return `${sign}${unit.prefix}${body}${suffix}`;
}

/** Text is shown as written; numbers are shortened, except ones that read like years. */
function formatValue(raw: unknown, unit: Unit = NO_UNIT, withSuffix = true): string {
  if (isMissing(raw)) return '—';
  if (typeof raw === 'string' && !/^-?\d{5,}(\.\d+)?$/.test(raw.trim())) {
    // Numbers stored as text still take their unit: '8.3' in population_billion.
    const n = toNumber(raw);
    return n !== null && hasUnit(unit) && /^-?[\d,.]+$/.test(raw.trim()) ? formatMeasure(n, unit, withSuffix) : raw.trim();
  }
  const n = toNumber(raw);
  if (n === null) return String(raw);
  if (!hasUnit(unit) && Number.isInteger(n) && n >= 1000 && n < 2100) return String(n);
  return formatMeasure(n, unit, withSuffix);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Writes an ISO date as 7 Jan 1610; a 1 January date is usually a stand-in for the year. */
/** Hyphens and dashes of every kind, as the model writes them in dates and ranges. */
const DASHES = /[\u2010-\u2015\u2212]/g;

function formatDate(value: string): string | null {
  const match = value.replace(DASHES, '-').match(/^(\d{3,4})-(\d{2})(?:-(\d{2}))?$/);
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
  const text = value.trim().replace(DASHES, '-');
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
  if (/(^|_)(percent|percentage|pct|share|ratio)(_|$)|_%/i.test(name) || parseUnit(name).unit.percent) return true;
  const sum = values.reduce((a, b) => a + b, 0);
  return values.every((v) => v >= 0) && Math.abs(sum - 100) <= 1.5;
}

function numericValues(rows: Row[], col: Column): number[] | null {
  const values = rows.map((r) => r[col.name]).filter((v) => !isMissing(v));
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
  if (poles.length === 2) return { low: sentence(poles[0]!), high: sentence(poles[1]!) };
  return { name: measureName(col.name), low: formatNumber(range[0]), high: formatNumber(range[1]) };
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

  readonly subtitle?: string;

  constructor(
    readonly table: string,
    schema: Column[],
    readonly rows: Row[],
  ) {
    const given = (key: string) => (typeof rows[0]?.[key] === 'string' && !isMissing(rows[0][key]) ? String(rows[0][key]).trim() : undefined);
    this.title = given('_title') ?? sentence(table);
    this.subtitle = given('_subtitle');
    this.columns = schema.filter((c) => !c.name.startsWith('_') && !isIdColumn(c));
    for (const col of this.columns) {
      const values = numericValues(rows, col);
      if (values) this.numeric.set(col.name, values);
    }
  }

  unit(col?: Column): Unit {
    return col ? parseUnit(col.name).unit : NO_UNIT;
  }

  /** A column named as a subject, without its unit, keeping acronyms the table writes in capitals: acl → ACL. */
  name(col: Column): string {
    // A name taken from the data, not a column identifier, is already written as it should read.
    if (/\s/.test(col.name)) return col.name;
    this.capitals ??= new Set(
      [this.title, this.subtitle ?? '', ...this.rows.flatMap((r) => Object.values(r).filter((v): v is string => typeof v === 'string'))]
        .join(' ')
        .match(/\b[A-Z][A-Z0-9]{1,5}\b/g) ?? [],
    );
    return humanize(parseUnit(col.name).base || col.name)
      .split(' ')
      .map((w) => (this.capitals!.has(w.toUpperCase()) ? w.toUpperCase() : w))
      .join(' ');
  }

  private capitals?: Set<string>;

  /** A cell as it's printed, in its column's unit. */
  format(row: Row, col: Column, withSuffix = true): string {
    if (isYearColumn(col.name, this.numeric.get(col.name) ?? [])) return cell(row, col) || '—';
    return formatDate(cell(row, col)) ?? formatValue(row[col.name], this.unit(col), withSuffix);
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
      .filter((c) => !isMissing(row[c.name]))
      .slice(0, MAX_DETAILS)
      .map((c) => {
        const n = toNumber(row[c.name]);
        // A bare yes or no means nothing without what it answers: Rings yes.
        if (/^(yes|no|true|false)$/i.test(cell(row, c))) return { label: measureName(c.name), value: cell(row, c).toLowerCase() };
        if (n === null || isYearColumn(c.name, this.numeric.get(c.name) ?? [])) return { value: formatDate(cell(row, c)) ?? cell(row, c) };
        return { label: measureName(c.name), value: this.format(row, c) };
      });
  }

  icon(row: Row): string | undefined {
    return row._icon ? String(row._icon) : undefined;
  }

  design(kind: InfographicKind, parts: Partial<InfographicDesign> = {}): InfographicDesign {
    return {
      table: this.table,
      title: this.title,
      subtitle: this.subtitle,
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
const WIDE_FIGURES = 3;
const MANY_FIGURES = 7;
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
    // A lone figure or two would leave a banner mostly empty.
    wide: t.rows.length >= WIDE_FIGURES,
    items: t.rows.filter((row) => !isMissing(row[value.name])).slice(0, MAX_FIGURES).map((row) => ({
      label: cell(row, label),
      value: toNumber(row[value.name]),
      display: [t.format(row, value), cell(row, unit)].filter(Boolean).join(' '),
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
  const unit = { ...t.unit(measure.col), percent: percent || t.unit(measure.col).percent };
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  // A chart position of 1 is the best, so positions run low to high.
  const direction = ordinal ? -1 : 1;
  // Rows without a value have nothing to draw.
  const known = t.rows.filter((row) => toNumber(row[name]) !== null);
  // One bar compares nothing; it's a headline figure.
  if (known.length === 1) {
    const row = known[0]!;
    return t.design('figures', {
      items: [{ label: cell(row, label) || measureName(name), value: toNumber(row[name]), display: formatMeasure(toNumber(row[name])!, unit), ratio: 1, details: t.details(row, rest) }],
    });
  }
  const rows = order === 'value'
    ? [...known].sort((a, b) => direction * (toNumber(b[name])! - toNumber(a[name])!))
    : known;
  return t.design('ranking', {
    ordinal,
    unit,
    measure: measureName(name),
    items: rows.slice(0, MAX_ITEMS).map((row, i) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label) || '—',
        value,
        // The unit is written once, on the first row, as a newspaper chart does.
        display: value === null ? '—' : ordinal ? `#${value}` : formatMeasure(value, unit, i === 0),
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
  const unit = t.unit(measure.col);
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
    measure: percent ? null : measureName(name),
    items: shown.map((r, i) => ({
      label: r.label,
      value: r.value,
      display: percent ? `${plain(r.value)}%` : formatMeasure(r.value, unit, i === 0),
      ratio: r.value / total,
      details: [],
    })),
  });
}

const MAX_SERIES = 3;
const MAX_CHANGE = 9.99;

/** A point along a trend's axis: a date, a year, or a number such as a distance, rounded to read. */
function periodLabel(t: TableReader, row: Row, label: Column): string {
  const n = toNumber(row[label.name]);
  if (n !== null && t.isNumeric(label) && !isYearLike(label, t) && !Number.isInteger(n)) return formatMeasure(+n.toPrecision(3), t.unit(label));
  return formatDate(cell(row, label)) ?? cell(row, label);
}

function trend(t: TableReader, label: Column, measure: Measure, others: Measure[] = []): InfographicDesign {
  const name = measure.col.name;
  const series = [measure, ...others].slice(0, MAX_SERIES);
  const unit = t.unit(measure.col);
  const known = t.rows.filter((row) => series.some((m) => toNumber(row[m.col.name]) !== null));
  // A single period is a set of headline figures, not a trend.
  if (known.length === 1) {
    const row = known[0]!;
    return t.design('figures', {
      wide: true,
      items: series
        .filter((m) => toNumber(row[m.col.name]) !== null)
        .map((m) => ({ label: measureName(m.col.name), value: toNumber(row[m.col.name]), display: t.format(row, m.col), ratio: 1, details: [], note: cell(row, label) })),
    });
  }
  const years = known.map((row) => parseYear(row[label.name]));
  const rows = years.every((y) => y !== null)
    ? [...known].sort((a, b) => parseYear(a[label.name])! - parseYear(b[label.name])!)
    : known;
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
      unit,
      subjects: series.map((m) => measureName(m.col.name)),
      wide: rows.length * series.length >= WIDE_TREND_ITEMS,
      items: rows.map((row) => ({
        label: periodLabel(t, row, label),
        value: null,
        display: '',
        ratio: 1,
        details: [],
        cells: series.map((m) => {
          const value = toNumber(row[m.col.name]);
          return { display: value === null ? '—' : formatMeasure(value, t.unit(m.col), false), ratio: (value ?? 0) / max, value };
        }),
      })),
    });
  }
  const points = rows.map((row) => ({ label: periodLabel(t, row, label), value: toNumber(row[name]) }));
  const max = span;
  const peak = points.reduce((best, p) => ((p.value ?? -Infinity) > (best.value ?? -Infinity) ? p : best), points[0]!);
  const first = points[0]?.value;
  const last = points.at(-1)?.value;
  const stats: InfographicStat[] = [];
  if (peak?.value != null) stats.push({ label: `Peak, ${peak.label}`, value: formatMeasure(peak.value, unit) });
  // A change from almost nothing, like deaths from 1 to 1.5m, isn't a meaningful percentage.
  if (first && last != null && points.length > 1 && Math.abs((last - first) / first) <= MAX_CHANGE) {
    const change = ((last - first) / Math.abs(first)) * 100;
    const sign = change > 0 ? '+' : change < 0 ? '−' : '';
    stats.push({ label: `Since ${points[0]!.label}`, value: `${sign}${formatNumber(Math.abs(Math.round(change)))}%` });
  }
  return t.design('trend', {
    baseline,
    unit,
    measure: measureName(name),
    wide: points.length >= WIDE_TREND_ITEMS,
    stats,
    items: points.map((p) => ({
      label: p.label,
      value: p.value,
      display: p.value === null ? '—' : formatMeasure(p.value, unit, false),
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
          ...(measure && value !== null ? [{ label: measureName(measure.col.name), value: t.format(row, measure.col) }] : []),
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
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => length / s <= 6) ?? 1000;
  const ticks: Array<{ at: number; label: string }> = [];
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    ticks.push({ at: (year - first) / length, label: formatYear(year) });
  }
  return t.design('spans', {
    range: [formatYear(first), formatYear(last)],
    ticks,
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

// A versus sets this many things side by side at most.
const MAX_SUBJECTS = 3;
// The first column of a versus written with attributes as rows.
const ATTRIBUTE_COLUMN = /^(criteri(on|a)|dimension|category|measure|parameter|spec|specification|quality|qualities|trait)s?$/i;
// Room for a versus laid out as a table: the attribute, then each subject.
const VERSUS_LABEL_WIDTH = 150;
const VERSUS_COLUMN = 140;
const VERSUS_WIDE_COLUMN = 200;
const GENERIC_SUBJECT = /^(factor|option|item|type|subject|choice|kind|thing|entity|col|column)_?([a-z]|\d+)?$/i;

function versus(t: TableReader): InfographicDesign | null {
  const [attribute, ...subjects] = t.columns;
  if (!attribute || subjects.length < 2) return null;
  // Columns named factor_a and factor_b leave the subjects' names in the first row: (Factor, Something you know, Something you have).
  if (t.rows.length >= 3 && subjects.every((c) => GENERIC_SUBJECT.test(c.name)) && subjects.every((c) => cell(t.rows[0]!, c))) {
    const [names, ...rest] = t.rows;
    const renamed = subjects.map((c) => ({ ...c, name: cell(names!, c) }));
    const schema = [attribute, ...renamed];
    const rows = rest.map((row) => Object.fromEntries([[attribute.name, row[attribute.name]], ...subjects.map((c, i) => [renamed[i]!.name, row[c.name]])]));
    return versus(new TableReader(t.table, schema, rows.map((r) => ({ ...r, _title: t.title, _subtitle: t.subtitle }))));
  }
  // One row per thing compared, with its attributes as columns, as a query of the base tables gives it.
  const compareRows = t.rows.length >= 2 && t.rows.length <= MAX_SUBJECTS && !FACT_COLUMN.test(attribute.name) && !ATTRIBUTE_COLUMN.test(attribute.name);
  if (compareRows && !t.isNumeric(attribute)) return versusOfRows(t, attribute, subjects);
  // One numeric attribute across the subjects is a ranking of them.
  if (t.rows.length === 1 && subjects.every((c) => t.isNumeric(c))) return rankSubjects(t, attribute, subjects);
  // Each row is a different attribute; repeats mean it's really a list of things.
  if (new Set(t.rows.map((row) => cell(row, attribute))).size < t.rows.length) return null;
  // Numbers compared period by period are series over time.
  if (t.rows.length >= MIN_TREND_POINTS && isPeriodColumn(t, attribute) && subjects.every((c) => t.isNumeric(c))) {
    const series = periodTrend(t);
    if (series) return series;
  }
  const compared = subjects.slice(0, 3);
  // Three subjects are a table, and need room for each column; long entries need more.
  const longest = Math.max(...compared.map((c) => Math.max(...t.rows.map((r) => cell(r, c).length))));
  return t.design('versus', {
    minWidth: compared.length > 2 ? VERSUS_LABEL_WIDTH + compared.length * (longest > LONG_TEXT ? VERSUS_WIDE_COLUMN : VERSUS_COLUMN) : undefined,
    subjects: compared.map((c) => t.name(c)),
    unit: parseUnit(attribute.name).unit,
    items: t.rows.slice(0, MAX_ITEMS).map((row) => {
      const { label, unit } = attributeUnit(cell(row, attribute));
      const values = compared.map((c) => (isMissing(row[c.name]) ? null : toNumber(row[c.name])));
      const numeric = values.every((v) => v !== null);
      const max = Math.max(...values.map((v) => Math.abs(v ?? 0))) || 1;
      return {
        label,
        value: null,
        display: '',
        ratio: 1,
        details: [],
        cells: compared.map((c, i) => ({
          display: hasUnit(unit) && values[i] != null && /^[-\d,.\s]+$/.test(cell(row, c)) ? formatMeasure(values[i]!, unit) : formatValue(row[c.name], t.unit(c)),
          ratio: numeric ? Math.abs(values[i]!) / max : null,
          value: values[i],
        })),
      };
    }),
  });
}

/** Two or three things side by side, each attribute a row: what a versus is, read from one row per thing. */
function versusOfRows(t: TableReader, name: Column, attributes: Column[]): InfographicDesign {
  const things = t.rows.slice(0, MAX_SUBJECTS);
  const longest = Math.max(...attributes.flatMap((c) => things.map((r) => t.format(r, c).length)));
  return t.design('versus', {
    minWidth: things.length > 2 ? VERSUS_LABEL_WIDTH + things.length * (longest > LONG_TEXT ? VERSUS_WIDE_COLUMN : VERSUS_COLUMN) : undefined,
    subjects: things.map((r) => cell(r, name)),
    items: attributes
      .filter((c) => things.some((r) => !isMissing(r[c.name])))
      .slice(0, MAX_ITEMS)
      .map((c) => {
        const values = things.map((r) => (isMissing(r[c.name]) ? null : toNumber(r[c.name])));
        // Years are compared as dates, not as sizes.
        const numeric = t.isNumeric(c) && !isYearLike(c, t) && values.every((v) => v !== null);
        const max = Math.max(...values.map((v) => Math.abs(v ?? 0))) || 1;
        return {
          label: measureName(c.name),
          value: null,
          display: '',
          ratio: 1,
          details: [],
          cells: things.map((r, i) => ({
            display: isMissing(r[c.name]) ? '—' : t.format(r, c),
            ratio: numeric ? Math.abs(values[i]!) / max : null,
            value: values[i],
          })),
        };
      }),
  });
}

/** An attribute such as 'Nominal GDP (US$ bn)' or 'Orbital period days' names the unit of its values. */
function attributeUnit(text: string): { label: string; unit: Unit } {
  const inner = text.match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  const tokens = (s: string) => s.replace(/int\$|us\$|\$/gi, ' usd ').replace(/[%]/g, ' pct ').replace(/[/²]/g, (c) => (c === '/' ? '_' : '2')).trim().replace(/\s+/g, '_');
  if (inner) {
    const { base, unit } = parseUnit(`x_${tokens(inner[2]!)}`);
    // Every word in the brackets was a unit, so the label drops them.
    if (base === 'x' && hasUnit(unit)) return { label: inner[1]!, unit };
    return { label: text, unit: NO_UNIT };
  }
  const { base, unit } = parseUnit(tokens(text));
  return hasUnit(unit) && base ? { label: sentence(base), unit } : { label: text, unit: NO_UNIT };
}

/** Turns a one-row comparison sideways, so each subject is ranked on the attribute. */
function rankSubjects(t: TableReader, attribute: Column, subjects: Column[]): InfographicDesign {
  const row = t.rows[0]!;
  const values = subjects.map((c) => toNumber(row[c.name]) ?? 0);
  const max = Math.max(...values.map(Math.abs), 0) || 1;
  return t.design('ranking', {
    measure: cell(row, attribute),
    items: subjects
      .map((c, i) => ({ label: t.name(c), value: values[i]!, display: formatValue(row[c.name], t.unit(c)), ratio: Math.abs(values[i]!) / max, details: [] }))
      .sort((a, b) => b.value - a.value),
  });
}

function scale(t: TableReader, label: Column, measure: Measure, note?: Column): InfographicDesign {
  const name = measure.col.name;
  const max = Math.max(...measure.values.map(Math.abs), 0) || 1;
  const rows = [...t.rows].sort((a, b) => (toNumber(b[name]) ?? 0) - (toNumber(a[name]) ?? 0));
  return t.design('scale', {
    measure: measureName(name),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label),
        value,
        display: t.format(row, measure.col),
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
    measure: measureName(name),
    perIcon: iconUnit(max),
    items: rows.slice(0, MAX_ITEMS).map((row) => {
      const value = toNumber(row[name]);
      return {
        label: cell(row, label),
        value,
        display: t.format(row, measure.col),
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
    items: t.rows.slice(0, MAX_ITEMS * 2).filter((row) => !isMissing(row[value.name])).map((row) => ({
      label: cell(row, fact),
      value: toNumber(row[value.name]),
      display: t.format(row, value),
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
    title: t.subtitle || !label ? t.title : cell(row, label) || t.title,
    measure: label && cell(row, label) ? t.title : null,
    items: t.others(label)
      .filter((c) => !isMissing(row[c.name]))
      .map((c) => ({ label: measureName(c.name), value: toNumber(row[c.name]), display: t.format(row, c), ratio: 1, details: [] })),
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
      // One measure across many things, like moons per planet, is a comparison of them.
      if (label && measure && t.rows.length >= MANY_FIGURES && !hasMixedUnits(t, label)) {
        if (SIZE_MEASURE.test(measure.col.name)) return scale(t, label, measure);
        return ranking(t, label, measure, t.others(label, measure.col).filter((c) => !t.isNumeric(c)));
      }
      return figures(t);
    case 'ranking':
      // Ranked by year, the rows are really a series over time.
      if (label && isPeriodColumn(t, label)) return periodTrend(t) ?? (measure ? ranking(t, label, measure, t.others(label, measure.col), 'given') : null);
      return label && measure ? ranking(t, label, measure, t.others(label, measure.col)) : null;
    case 'share': {
      // Percentages are the parts; a column of totals beside them is detail.
      const percent = t.measure(numbers.find((c) => isPercentColumn(c.name, t.numeric.get(c.name)!)));
      if (label && percent && isWhole(percent)) return share(t, label, percent);
      if (!label || !measure) return null;
      if (isPeriodColumn(t, label) && !isWhole(measure)) return periodTrend(t) ?? ranking(t, label, measure, t.others(label, measure.col), 'given');
      return isWhole(measure) ? share(t, label, measure) : ranking(t, label, measure, t.others(label, measure.col));
    }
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
      // An attribute with a column for each subject, as in (Voting rights, yes, no), compares them.
      if (t.columns.length >= 3 && t.rows.length >= 2 && t.columns.slice(1).every((c) => !NOT_A_SUBJECT.test(c.name) && !isYearLike(c, t))) {
        const compared = versus(t);
        if (compared) return compared;
      }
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
  // Most labels name a unit, and not all the same one; a few notes like (renewables) aren't units.
  const named = units.filter(Boolean);
  return named.length >= 2 && named.length >= units.length / 2 && new Set(named).size > 1;
}

const PERIOD =
  /^((jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?|january|february|march|april|may|june|july|august|september|october|november|december|(mon|tues|wednes|thurs|fri|satur|sun)day|mon|tue|wed|thu|fri|sat|sun|q[1-4]|h[12]|(week|day|month|year|quarter)\s*\d+)(\s+\d{2,4})?$/i;
const MIN_TREND_POINTS = 3;
const SIZE_MEASURE = /(diameter|radius|size|area|mass|weight|height|length|volume|width)/i;
const FACT_COLUMN = /^(fact|attribute|property|key|metric|stat|feature|field|characteristic|aspect)s?$/i;
const STEP_COLUMN = /^(step|stage|phase)s?(_?(number|no|num|order))?$|^order$/i;
const LONG_TEXT = 30;
// A tally whose biggest group is smaller than this counts nothing worth drawing.
const MIN_TALLY = 3;
// Columns that hold a fact's value or a note about it, not a subject to compare.
const NOT_A_SUBJECT = /^(values?|amounts?|figures?|numbers?|counts?|years?|dates?|notes?|sources?|descriptions?|details?|comments?|context|units?|examples?)$/i;
const FIGURES_TO_COMPARE = 4;
const SELF_COUNT = /\b(listed|mentioned|covered|included|featured|shown|in (this|these) (table|panel|list)s?)\b/i;
const MEASURED_KINDS = new Set<InfographicKind>(['figures', 'ranking', 'isotype', 'breakdown', 'scale']);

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
    if (max >= MIN_TALLY) return t.design('breakdown', {
      measure: sentence(categoryCol.name),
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
  return sensible((visual && t.columns.length ? requested(t, visual) : null) ?? inferred(t, foreignKeyColumns));
}

/** Catches designs that would say nothing, or something silly, whichever visual was asked for. */
function sensible(d: InfographicDesign): InfographicDesign {
  // A count of the answer's own rows, like '6 breakthroughs listed', says nothing about the subject.
  const items = d.kind === 'figures' ? d.items.filter((i) => !SELF_COUNT.test(i.label)) : d.items;
  if (items.length < d.items.length) return sensible({ ...d, items });
  // Rows that all carry the same name aren't a list of anything.
  if (d.kind !== 'quote' && items.length >= 2 && new Set(items.map((i) => i.label)).size === 1) return { ...d, items: [] };
  // The same number for every row, like a count of 1 for each kind, measures nothing; the rows are a list of kinds.
  const values = items.map((i) => i.value);
  const constant = items.length >= 2 && values.every((v) => v !== null && v === values[0]);
  if (MEASURED_KINDS.has(d.kind) && constant && (d.kind !== 'figures' || Math.abs(values[0]!) <= 1)) {
    const terms = items.map((i) => {
      const note = i.note ?? (i.details.map((x) => x.value).join(', ') || undefined);
      return { ...i, value: null, display: '', note, details: i.note ? i.details : [] };
    });
    // Names with nothing said about them are a list that teaches nothing.
    if (!terms.some((i) => i.note)) return { ...d, items: [] };
    return { ...d, kind: 'glossary', wide: false, stats: [], hero: null, measure: null, unit: undefined, items: terms };
  }
  // Values that only number the rows, 1, 2, 3, count nothing; the rows are a list of kinds.
  const numbering = items.length >= 2 && values.every((v, n) => v === n + 1);
  if (MEASURED_KINDS.has(d.kind) && numbering) return sensible({ ...d, items: items.map((i) => ({ ...i, value: 1 })) });
  // One point isn't a trend, and one or two moments aren't a timeline; they're dated facts.
  if (d.kind === 'trend' && items.length === 1) return { ...d, kind: 'figures', stats: [], items: items.map((i) => ({ ...i, note: i.label, label: d.measure ?? i.label })) };
  if ((d.kind === 'timeline' && items.length <= 2) || (d.kind === 'spans' && items.length === 1)) {
    if (items.length === 2) return { ...d, kind: 'figures', items: items.map((i) => ({ ...i, note: i.details.map((x) => x.value).join(', ') || undefined, details: [] })) };
    const [only] = items;
    return { ...d, kind: 'figures', items: [{ ...only!, note: only!.details.map((x) => x.value).join(', ') || undefined, details: [] }] };
  }
  if (d.kind === 'steps' && items.length === 1) return { ...d, kind: 'glossary' };
  // Several things each given a number in one named unit, like reigns in years, are compared better as bars.
  // Bare numbers are left alone: they may be years, or counts of different things.
  const units = items.map((i) => i.display.replace(/[-\d,.\s]+/g, ' ').trim());
  if (d.kind === 'figures' && items.length >= FIGURES_TO_COMPARE && !constant && items.every((i) => i.value !== null && i.value >= 0) && units[0] && new Set(units).size === 1) {
    const max = Math.max(...values.map((v) => v!)) || 1;
    return {
      ...d,
      kind: 'ranking',
      wide: false,
      items: [...items]
        .sort((a, b) => b.value! - a.value!)
        .map((i, n) => ({ ...i, ratio: i.value! / max, details: i.note ? [{ value: i.note }] : i.details, note: undefined, display: n === 0 ? i.display : i.display.replace(units[0]!, '').trim() || i.display })),
    };
  }
  return d;
}
