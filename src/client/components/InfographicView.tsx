import { type Component, type JSX, For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, onMount } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { snapshots, currentSnapshotId, visibleTables, messages, type TableData } from '../stores/appStore';
import { computeChangedTables } from '../utils/helpers';
import LoadingStage, { pendingMessage } from './LoadingStage';
import { designInfographic, formatMeasure, isPanel, parseYear, type InfographicDesign, type InfographicItem } from '../utils/infographic';
import { designPaths, designRelations } from '../utils/relations';

const WAFFLE_CELLS = 100;
const MIN_POSTER_WIDTH = 400;
const POSTER_GAP = 20;
// Hues a poster drawn in one ink can take, in the order posters take them.
const TONES = 6;
const MATRIX_SIZE = 340;
const MATRIX_INSET = { left: 30, right: 10, top: 10, bottom: 30 };
const MATRIX_LABEL_WIDTH = 60;
const MATRIX_LABEL_HEIGHT = 13;
const TREND_LABELS = 12;
const TREND_ALL_VALUES = 8;
// A run of this many dated points reads as a line; fewer, or named periods, as columns.
const LINE_POINTS = 6;
const LINE_HEIGHT = 230;
const LINE_PAD = { top: 22, right: 64, bottom: 28 };
const LINE_TICKS = 4;
const LINE_X_LABELS = 6;
const LINE_LABEL_GAP = 52;
// Longer facts read as a sentence under their label rather than beside it.
const LONG_FACT = 32;
// A figure longer than this is a phrase, set as text rather than a big number.
const LONG_FIGURE = 16;
// This many numbers in common mark one poster as a repeat of another.
const SAME_NUMBERS = 2;
const NODE_HEIGHT = 30;
const NODE_GAP = 8;
const NETWORK_HEAD = 34;
const NETWORK_MIN_GAP = 48;
const NODE_MAX_WIDTH = 240;
const NODE_MIN_WIDTH = 112;
const NETWORK_NARROW_GAP = 28;

/** Round values for a chart's gridlines, spanning lo to hi. */
function niceTicks(lo: number, hi: number, count: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const magnitude = 10 ** Math.floor(Math.log10(span / count));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => span / s <= count) ?? 10 * magnitude;
  const ticks: number[] = [];
  for (let v = Math.floor(lo / step) * step; v <= Math.ceil(hi / step) * step + step / 2; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

/** Tracks an element's width, for charts drawn to the pixel. */
function useWidth(): [(el: HTMLElement) => void, () => number] {
  const [width, setWidth] = createSignal(0);
  let observer: ResizeObserver | undefined;
  onCleanup(() => observer?.disconnect());
  return [
    (el) => {
      observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
      observer.observe(el);
    },
    width,
  ];
}

const percent = (ratio: number) => {
  const pct = ratio * 100;
  return `${pct > 0 && pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
};

const delay = (i: number, step = 60) => ({ '--delay': `${i * step}ms` });

type VisualProps = { design: InfographicDesign; links: Record<string, string> };

const Label: Component<{ text: string; links: Record<string, string> }> = (props) => (
  <Show when={props.links[props.text]} fallback={<span>{props.text}</span>}>
    {(href) => (
      <a href={href()} target="_blank" rel="noopener noreferrer">
        {props.text}
      </a>
    )}
  </Show>
);

const Details: Component<{ item: InfographicItem; links: Record<string, string> }> = (props) => (
  <Show when={props.item.details.length}>
    <div class="ig-details">
      <For each={props.item.details}>
        {(d) => (
          <span class="ig-detail">
            <Show when={d.label}>
              <span class="ig-detail-label">{d.label}</span>{' '}
            </Show>
            <Label text={d.value} links={props.links} />
          </span>
        )}
      </For>
    </div>
  </Show>
);

const Figures: Component<VisualProps> = (props) => (
  <div class="ig-figures">
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-figure" style={delay(i(), 80)}>
          <span class="ig-figure-value" classList={{ words: !/\d/.test(item.display) || item.display.length > LONG_FIGURE }} style={{ '--chars': item.display.length }}>
            {item.display}
          </span>
          <span class="ig-figure-label"><Label text={item.label} links={props.links} /></span>
          <Show when={item.note}>
            <p class="ig-figure-note">{item.note}</p>
          </Show>
        </div>
      )}
    </For>
  </div>
);

const Ranking: Component<VisualProps> = (props) => (
  <ol class="ig-ranking" classList={{ ordinal: !!props.design.ordinal }}>
    <For each={props.design.items}>
      {(item, i) => (
        <li class="ig-rank-row" classList={{ negative: (item.value ?? 0) < 0 }} style={{ '--ratio': item.ratio, ...delay(i(), 40) }}>
          <div class="ig-rank-name">
            <span class="ig-rank-label"><Label text={item.label} links={props.links} /></span>
            <Details item={item} links={props.links} />
          </div>
          <div class="ig-rank-track">
            <span class="ig-rank-bar" />
            <span class="ig-rank-value">{item.display}</span>
          </div>
        </li>
      )}
    </For>
  </ol>
);

/** A 10×10 grid where each square is one percent. */
const Share: Component<VisualProps> = (props) => {
  // Largest remainders round the slices to whole squares that still add up to 100.
  const cells = createMemo(() => {
    const exact = props.design.items.map((item) => item.ratio * WAFFLE_CELLS);
    const counts = exact.map(Math.floor);
    const remaining = WAFFLE_CELLS - counts.reduce((a, b) => a + b, 0);
    const byRemainder = exact.map((e, i) => ({ i, r: e - Math.floor(e) })).sort((a, b) => b.r - a.r);
    for (let k = 0; k < remaining && k < byRemainder.length; k++) counts[byRemainder[k]!.i]!++;
    return counts.flatMap((count, slice) => Array.from({ length: count }, () => slice));
  });
  // The remainder is grey, so the named slices keep the colours.
  const fill = (slice: number) => (props.design.items[slice]?.label === 'Other' ? 'other' : slice);

  return (
    <div class="ig-share">
      <div class="ig-waffle">
        <For each={cells()}>
          {(slice, i) => <span class={`ig-cell ig-fill-${fill(slice)}`} style={delay(i(), 6)} />}
        </For>
      </div>
      <ul class="ig-legend">
        <For each={props.design.items}>
          {(item, i) => (
            <li class="ig-legend-row">
              <span class={`ig-swatch ig-fill-${fill(i())}`} />
              <span class="ig-legend-pct">{percent(item.ratio)}</span>
              <span class="ig-legend-label"><Label text={item.label} links={props.links} /></span>
              <Show when={props.design.measure}>
                <span class="ig-legend-value">{item.display}</span>
              </Show>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
};

/** A dated series as lines on a gridded chart; short or named runs fall back to columns. */
const Trend: Component<VisualProps> = (props) => (
  <Show
    when={props.design.items.length >= LINE_POINTS && props.design.items.every((i) => parseYear(i.label) !== null)}
    fallback={<Columns {...props} />}
  >
    <Line {...props} />
  </Show>
);

const Line: Component<VisualProps> = (props) => {
  const [measure, width] = useWidth();
  const items = () => props.design.items;
  const multi = () => (props.design.subjects?.length ?? 0) > 1;
  const series = createMemo(() =>
    multi()
      ? props.design.subjects!.map((name, s) => ({ name, values: items().map((i) => i.cells?.[s]?.value ?? null) }))
      : [{ name: props.design.measure ?? '', values: items().map((i) => i.value) }],
  );
  const years = createMemo(() => items().map((i) => parseYear(i.label)!));
  const scale = createMemo(() => {
    const all = series().flatMap((s) => s.values).filter((v): v is number => v !== null);
    let lo = Math.min(...all);
    const hi = Math.max(...all);
    // A line needn't start at zero, but one that's most of the way there should.
    if (lo >= 0 && lo < hi * 0.5) lo = 0;
    const ticks = niceTicks(lo, hi, LINE_TICKS);
    return { ticks, lo: ticks[0]!, hi: ticks.at(-1)! };
  });
  const plotWidth = () => Math.max(0, width() - LINE_PAD.right);
  const first = () => years()[0]!;
  const span = () => years().at(-1)! - first() || 1;
  const x = (i: number) => ((years()[i]! - first()) / span()) * plotWidth();
  const y = (v: number) => {
    const { lo, hi } = scale();
    return LINE_PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (LINE_HEIGHT - LINE_PAD.top - LINE_PAD.bottom);
  };
  const path = (values: Array<number | null>) => {
    let d = '';
    let open = false;
    values.forEach((v, i) => {
      if (v === null) return void (open = false);
      d += `${open ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      open = true;
    });
    return d;
  };
  // First, last and evenly spaced years between, kept clear of each other on screen.
  const xLabels = createMemo(() => {
    const n = items().length;
    const step = Math.max(1, Math.ceil((n - 1) / (LINE_X_LABELS - 1)));
    const candidates = [0, n - 1];
    for (let i = step; i < n - 1; i += step) candidates.push(i);
    const placed: number[] = [];
    for (const i of candidates) if (placed.every((p) => Math.abs(x(p) - x(i)) >= LINE_LABEL_GAP)) placed.push(i);
    return placed.sort((a, b) => a - b);
  });
  const unit = () => props.design.unit ?? { prefix: '', suffix: '', scale: 1, percent: false };
  const lastIndex = (values: Array<number | null>) => values.findLastIndex((v) => v !== null);
  // A single unbroken line is shaded down to the axis.
  const area = () => {
    const values = series()[0]!.values;
    if (multi() || values.some((v) => v === null)) return '';
    const base = y(scale().lo).toFixed(1);
    return `${path(values)}L${x(values.length - 1).toFixed(1)},${base}L${x(0).toFixed(1)},${base}Z`;
  };
  const gradient = createUniqueId();
  const peakIndex = createMemo(() => {
    const values = series()[0]!.values;
    let best = -1;
    values.forEach((v, i) => { if (v !== null && (best === -1 || v > values[best]!)) best = i; });
    return best;
  });

  return (
    <div class="ig-line-wrap">
      <Show when={multi()}>
        <ul class="ig-series-key">
          <For each={series()}>
            {(s, i) => (
              <li>
                <span class={`ig-key-line ig-series-${i()}`} />
                {s.name}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div ref={measure} class="ig-line">
        <Show when={width() > 0}>
          <svg width={width()} height={LINE_HEIGHT} viewBox={`0 0 ${width()} ${LINE_HEIGHT}`}>
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stop-color="var(--spot)" stop-opacity="0.32" />
                <stop offset="1" stop-color="var(--spot)" stop-opacity="0" />
              </linearGradient>
            </defs>
            <Show when={area()}>
              <path class="ig-line-area" d={area()} fill={`url(#${gradient})`} />
            </Show>
            <For each={scale().ticks}>
              {(tick, i) => (
                <g class="ig-grid-line" classList={{ zero: tick === 0 }}>
                  <line x1={0} x2={width()} y1={y(tick)} y2={y(tick)} />
                  <text x={0} y={y(tick) - 5}>{formatMeasure(tick, unit(), i() === scale().ticks.length - 1)}</text>
                </g>
              )}
            </For>
            <For each={xLabels()}>
              {(i) => (
                <text class="ig-x-label" x={x(i)} y={LINE_HEIGHT - 6} text-anchor={i === 0 ? 'start' : i === items().length - 1 ? 'end' : 'middle'}>
                  {items()[i]!.label}
                </text>
              )}
            </For>
            <For each={series()}>
              {(s, k) => {
                const last = () => lastIndex(s.values);
                return (
                  <g class={`ig-series ig-series-${k()}`}>
                    <path class="ig-line-path" d={path(s.values)} pathLength="1" />
                    <Show when={last() >= 0}>
                      <circle class="ig-line-dot" cx={x(last())} cy={y(s.values[last()]!)} r={3.5} />
                      <text class="ig-line-end" x={x(last()) + 8} y={y(s.values[last()]!) + 4}>
                        {formatMeasure(s.values[last()]!, unit(), false)}
                      </text>
                    </Show>
                  </g>
                );
              }}
            </For>
            {/* The peak is called out when the line doesn't end on it. */}
            <Show when={!multi() && peakIndex() >= 0 && peakIndex() !== lastIndex(series()[0]!.values) && series()[0]!.values[peakIndex()]! > series()[0]!.values[lastIndex(series()[0]!.values)]!}>
              <g class="ig-series ig-series-0 ig-line-peak">
                <circle class="ig-line-dot" cx={x(peakIndex())} cy={y(series()[0]!.values[peakIndex()]!)} r={3.5} />
                <text x={x(peakIndex())} y={y(series()[0]!.values[peakIndex()]!) - 9} text-anchor="middle">
                  {formatMeasure(series()[0]!.values[peakIndex()]!, unit(), false)}
                </text>
              </g>
            </Show>
          </svg>
        </Show>
      </div>
    </div>
  );
};

/** Columns in order, with the peak picked out in spot ink. */
const Columns: Component<VisualProps> = (props) => {
  const items = () => props.design.items;
  // Only the first of tied peaks is picked out.
  const peakIndex = createMemo(() => {
    const ratios = items().map((i) => i.ratio);
    return ratios.indexOf(Math.max(...ratios));
  });
  const every = () => Math.ceil(items().length / TREND_LABELS);
  const last = () => items().length - 1;
  const showValue = (i: number) =>
    items().length <= TREND_ALL_VALUES || i === 0 || i === last() || i === peakIndex();

  const series = () => props.design.subjects ?? [];

  return (
    <Show
      when={series().length < 2}
      fallback={
        <div class="ig-trend-multi">
          <ul class="ig-series-key">
            <For each={series()}>
              {(name, s) => (
                <li>
                  <span class={`ig-swatch ig-series-${s()}`} />
                  {name}
                </li>
              )}
            </For>
          </ul>
          <div class="ig-trend" style={{ '--base': props.design.baseline ?? 0 }}>
            <For each={items()}>
              {(item, i) => (
                <div class="ig-col" style={delay(i(), 40)}>
                  <div class="ig-col-plot ig-col-group">
                    <For each={item.cells}>
                      {(c, s) => (
                        <span class={`ig-col-slot ig-series-${s()}`} classList={{ negative: (c.ratio ?? 0) < 0 }} style={{ '--ratio': c.ratio ?? 0 }}>
                          <span class="ig-col-value" classList={{ hidden: items().length * series().length > TREND_ALL_VALUES * 2 }}>
                            {c.display}
                          </span>
                          <span class="ig-col-bar" />
                        </span>
                      )}
                    </For>
                  </div>
                  <span class="ig-col-label" classList={{ hidden: i() % every() !== 0 && i() !== last() }}>
                    {item.label}
                  </span>
                </div>
              )}
            </For>
          </div>
        </div>
      }
    >
    <div class="ig-trend" style={{ '--base': props.design.baseline ?? 0 }}>
      <For each={items()}>
        {(item, i) => (
          <div class="ig-col" classList={{ peak: i() === peakIndex(), negative: item.ratio < 0 }} style={{ '--ratio': item.ratio, ...delay(i(), 40) }}>
            <div class="ig-col-plot">
              <span class="ig-col-value" classList={{ hidden: !showValue(i()) }}>{item.display}</span>
              <span class="ig-col-bar" />
            </div>
            <span class="ig-col-label" classList={{ hidden: i() % every() !== 0 && i() !== last() }}>
              {item.label}
            </span>
          </div>
        )}
      </For>
    </div>
    </Show>
  );
};

const Timeline: Component<VisualProps> = (props) => (
  <ol class="ig-timeline">
    <For each={props.design.items}>
      {(item, i) => (
        <li class="ig-tl-row" style={{ '--ratio': item.ratio, ...delay(i()) }}>
          <span class="ig-tl-date">{item.display}</span>
          <span class="ig-tl-marker" />
          <div class="ig-tl-body">
            <span class="ig-tl-label"><Label text={item.label} links={props.links} /></span>
            <Show when={props.design.measure}>
              <div class="ig-bar"><div class="ig-bar-fill" /></div>
            </Show>
            <Details item={item} links={props.links} />
          </div>
        </li>
      )}
    </For>
  </ol>
);

/** Periods as bars along one run of years, like reigns or lifespans. */
const Spans: Component<VisualProps> = (props) => (
  <div class="ig-spans">
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-span-row" style={{ '--start': item.start ?? 0, '--end': item.end ?? 0, ...delay(i()) }}>
          <div class="ig-span-name">
            <span class="ig-span-label"><Label text={item.label} links={props.links} /></span>
            <span class="ig-span-dates">{item.display}</span>
          </div>
          <div class="ig-span-track">
            {/* Each row draws its stretch of the year grid, so the lines run unbroken down the chart. */}
            <For each={props.design.ticks}>{(tick) => <span class="ig-span-tick" style={{ '--at': tick.at }} />}</For>
            <span class="ig-span-bar" />
          </div>
        </div>
      )}
    </For>
    <div class="ig-span-axis">
      <For each={props.design.ticks}>{(tick) => <span style={{ '--at': tick.at }}>{tick.label}</span>}</For>
    </div>
  </div>
);

const Steps: Component<VisualProps> = (props) => (
  <ol class="ig-steps">
    <For each={props.design.items}>
      {(item, i) => (
        <li class="ig-step" style={delay(i(), 80)}>
          <span class="ig-step-num">{i() + 1}</span>
          <div class="ig-step-body">
            <h3 class="ig-step-title"><Label text={item.label} links={props.links} /></h3>
            <Show when={item.note}>
              <p class="ig-step-note">{item.note}</p>
            </Show>
            <Details item={item} links={props.links} />
          </div>
        </li>
      )}
    </For>
  </ol>
);

const Versus: Component<VisualProps> = (props) => {
  const subjects = () => props.design.subjects ?? [];
  const VsCell: Component<{ item: InfographicItem; index: number }> = (p) => {
    const c = () => p.item.cells![p.index]!;
    return (
      <div class={`ig-vs-cell ig-vs-${p.index}`} classList={{ lead: c().ratio === 1, yes: /^yes$/i.test(c().display), no: /^no$/i.test(c().display) }} style={{ '--ratio': c().ratio ?? 0 }}>
        <span class="ig-vs-value"><Label text={c().display} links={props.links} /></span>
        <Show when={c().ratio !== null}>
          <span class="ig-vs-bar" />
        </Show>
      </div>
    );
  };

  return (
    <Show
      when={subjects().length === 2}
      fallback={
        <div class="ig-versus ig-versus-grid" style={{ '--subjects': subjects().length }}>
          <span />
          <For each={subjects()}>{(s, i) => <span class={`ig-vs-subject ig-vs-${i()}`}>{s}</span>}</For>
          <For each={props.design.items}>
            {(item) => (
              <>
                <span class="ig-vs-attr">{item.label}</span>
                <For each={subjects()}>{(_, i) => <VsCell item={item} index={i()} />}</For>
              </>
            )}
          </For>
        </div>
      }
    >
      <div class="ig-versus ig-versus-duel">
        <span class="ig-vs-subject ig-vs-0">{subjects()[0]}</span>
        <span class="ig-vs-mark">vs</span>
        <span class="ig-vs-subject ig-vs-1">{subjects()[1]}</span>
        <For each={props.design.items}>
          {(item) => (
            <>
              <VsCell item={item} index={0} />
              <span class="ig-vs-attr">{item.label}</span>
              <VsCell item={item} index={1} />
            </>
          )}
        </For>
      </div>
    </Show>
  );
};

/** Circles sized by area, side by side on one baseline. */
const Scale: Component<VisualProps> = (props) => (
  <div class="ig-scale">
    <For each={props.design.items}>
      {(item, i) => (
        <figure class="ig-orb-wrap" style={{ '--ratio': item.ratio, ...delay(i(), 90) }}>
          <span class="ig-orb" />
          <figcaption>
            <span class="ig-orb-label"><Label text={item.label} links={props.links} /></span>
            <span class="ig-orb-value">{item.display}</span>
            <Show when={item.note}>
              <span class="ig-orb-note">{item.note}</span>
            </Show>
          </figcaption>
        </figure>
      )}
    </For>
  </div>
);

/** Rows of repeated icons, each standing for a round number of things. */
const Isotype: Component<VisualProps> = (props) => {
  const perIcon = () => props.design.perIcon ?? 1;
  // Whole icons, then a clipped one for the remainder.
  const icons = (item: InfographicItem) => {
    const count = (item.value ?? 0) / perIcon();
    const whole = Math.floor(count);
    const part = count - whole;
    return [...Array.from({ length: whole }, () => 1), ...(part > 0.05 ? [part] : [])];
  };
  const keyIcon = () => props.design.items.find((i) => i.icon)?.icon;

  return (
    <div class="ig-isotype">
      <For each={props.design.items}>
        {(item, i) => (
          <div class="ig-iso-row">
            <div class="ig-iso-head">
              <span class="ig-iso-label"><Label text={item.label} links={props.links} /></span>
              <span class="ig-iso-value">{item.display}</span>
            </div>
            <div class="ig-iso-icons" classList={{ emoji: !!item.icon }}>
              <For each={icons(item)}>
                {(part, d) => (
                  <span class="ig-iso-icon" classList={{ partial: part < 1 }} style={{ '--part': part, ...delay(i() * 3 + d(), 25) }}>
                    {item.icon}
                  </span>
                )}
              </For>
            </div>
            <Details item={item} links={props.links} />
          </div>
        )}
      </For>
      <Show when={perIcon() > 1}>
        <span class="ig-footnote">
          <span class="ig-iso-icons" classList={{ emoji: !!keyIcon() }}>
            <span class="ig-iso-icon">{keyIcon()}</span>
          </span>
          = {perIcon().toLocaleString()}
        </span>
      </Show>
    </div>
  );
};

const Quotes: Component<VisualProps> = (props) => (
  <div class="ig-quotes">
    <For each={props.design.items}>
      {(item, i) => (
        <blockquote class="ig-quote" style={delay(i(), 100)}>
          <p class="ig-quote-text">{item.note}</p>
          <Show when={item.label || item.details.length}>
            <footer class="ig-quote-by">
              <Show when={item.label}>
                <span class="ig-quote-name"><Label text={item.label} links={props.links} /></span>
              </Show>
              <For each={item.details}>{(d) => <span class="ig-quote-context">{d.value}</span>}</For>
            </footer>
          </Show>
        </blockquote>
      )}
    </For>
  </div>
);

const Profile: Component<VisualProps> = (props) => (
  <dl class="ig-profile">
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-fact" classList={{ long: item.display.length > LONG_FACT }} style={delay(i(), 40)}>
          <dt>{item.label}</dt>
          <dd><Label text={item.display} links={props.links} /></dd>
        </div>
      )}
    </For>
  </dl>
);

const Spectrum: Component<VisualProps> = (props) => (
  <div class="ig-spectrum">
    <Show when={props.design.xAxis}>
      {(axis) => (
        <div class="ig-poles">
          <span>← {axis().low}</span>
          <Show when={axis().name}>
            <span class="ig-axis-name">{axis().name}</span>
          </Show>
          <span>{axis().high} →</span>
        </div>
      )}
    </Show>
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-spec-row" style={{ '--x': item.x ?? 0, ...delay(i()) }}>
          <div class="ig-spec-track"><span class="ig-spec-marker" /></div>
          <span class="ig-spec-label">
            <Label text={item.label} links={props.links} />
            <Show when={item.note}>
              <span class="ig-spec-note"> {item.note}</span>
            </Show>
          </span>
        </div>
      )}
    </For>
  </div>
);

/** Items plotted on two axes, split into quadrants. */
const Matrix: Component<VisualProps> = (props) => {
  const { left, right, top, bottom } = MATRIX_INSET;
  const w = MATRIX_SIZE - left - right;
  const h = MATRIX_SIZE - top - bottom;
  const px = (x = 0) => left + x * w;
  const py = (y = 0) => top + (1 - y) * h;
  // Labels near the right edge sit to the left of their dot.
  const flip = (x = 0) => x > 0.65;
  // Labels that would overlap one placed above them are nudged down.
  const nudges = createMemo(() => {
    const placed: Array<{ x: number; y: number; flip: boolean }> = [];
    const offsets = new Map<InfographicItem, number>();
    const byHeight = [...props.design.items].sort((a, b) => py(a.y) - py(b.y));
    for (const item of byHeight) {
      const x = px(item.x);
      let y = py(item.y);
      const start = y;
      while (placed.some((p) => p.flip === flip(item.x) && Math.abs(p.x - x) < MATRIX_LABEL_WIDTH && Math.abs(p.y - y) < MATRIX_LABEL_HEIGHT)) {
        y += MATRIX_LABEL_HEIGHT;
      }
      placed.push({ x, y, flip: flip(item.x) });
      offsets.set(item, y - start);
    }
    return offsets;
  });

  return (
    <svg class="ig-matrix" viewBox={`0 0 ${MATRIX_SIZE} ${MATRIX_SIZE}`}>
      <rect class="ig-mx-hot" x={px(0.5)} y={py(1)} width={w / 2} height={h / 2} />
      <rect class="ig-mx-frame" x={left} y={top} width={w} height={h} />
      <line class="ig-mx-cross" x1={px(0.5)} x2={px(0.5)} y1={py(0)} y2={py(1)} />
      <line class="ig-mx-cross" x1={px(0)} x2={px(1)} y1={py(0.5)} y2={py(0.5)} />
      <Show when={props.design.xAxis}>
        {(axis) => (
          <g class="ig-mx-axis">
            <text x={px(0)} y={MATRIX_SIZE - 10} text-anchor="start">{axis().low}</text>
            <Show when={axis().name}>
              <text x={px(0.5)} y={MATRIX_SIZE - 10} text-anchor="middle" class="ig-mx-axis-name">{axis().name}</text>
            </Show>
            <text x={px(1)} y={MATRIX_SIZE - 10} text-anchor="end">{axis().high} →</text>
          </g>
        )}
      </Show>
      <Show when={props.design.yAxis}>
        {(axis) => (
          <g class="ig-mx-axis" transform={`translate(${left - 12} 0) rotate(-90)`}>
            <text x={-py(0)} y={0} text-anchor="start">{axis().low}</text>
            <Show when={axis().name}>
              <text x={-py(0.5)} y={0} text-anchor="middle" class="ig-mx-axis-name">{axis().name}</text>
            </Show>
            <text x={-py(1)} y={0} text-anchor="end">{axis().high} →</text>
          </g>
        )}
      </Show>
      <For each={props.design.items}>
        {(item, i) => (
          <g transform={`translate(${px(item.x)} ${py(item.y)})`}>
            <g class="ig-mx-point" style={delay(i(), 70)}>
              <circle r="7" class="ig-mx-dot" />
              <text x={flip(item.x) ? -11 : 11} y={4 + (nudges().get(item) ?? 0)} text-anchor={flip(item.x) ? 'end' : 'start'} class="ig-mx-label">
                {item.label}
              </text>
            </g>
          </g>
        )}
      </For>
    </svg>
  );
};

const Glossary: Component<VisualProps> = (props) => (
  <dl class="ig-glossary">
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-entry" style={delay(i(), 50)}>
          <dt>
            <Label text={item.label} links={props.links} />
          </dt>
          <dd>
            <Show when={item.note}>{item.note}</Show>
            <Details item={item} links={props.links} />
          </dd>
        </div>
      )}
    </For>
  </dl>
);

const Cards: Component<VisualProps> = (props) => (
  <ol class="ig-cards">
    <For each={props.design.items}>
      {(item, i) => (
        <li class="ig-card" style={delay(i(), 50)}>
          <span class="ig-card-label"><Label text={item.label} links={props.links} /></span>
          <Show when={item.details[0]}>
            {(lead) => (
              <span class="ig-card-lead">
                <Show when={lead().label}>
                  <span class="ig-detail-label">{lead().label}</span>{' '}
                </Show>
                <Label text={lead().value} links={props.links} />
              </span>
            )}
          </Show>
          <Details item={{ ...item, details: item.details.slice(1) }} links={props.links} />
        </li>
      )}
    </For>
  </ol>
);

/** Things of each kind in a column, with a line for every link between neighbouring kinds. */
const Network: Component<VisualProps> = (props) => {
  const [measure, width] = useWidth();
  const layers = () => props.design.layers ?? [];
  const links = () => props.design.links ?? [];
  // The thing being pointed at, as layer:key; what it reaches is lit and the rest dimmed.
  const [active, setActive] = createSignal<string | null>(null);
  const id = (layer: number, key: string) => `${layer}:${key}`;

  const geometry = createMemo(() => {
    const n = layers().length;
    // Names keep to a readable width, and the room left over goes to the links between them.
    // On a narrow screen the names keep a readable width and the diagram scrolls sideways.
    const nodeWidth = Math.max(NODE_MIN_WIDTH, Math.min(NODE_MAX_WIDTH, (width() - NETWORK_MIN_GAP * (n - 1)) / n));
    const gap = n > 1 ? Math.max(NETWORK_NARROW_GAP, (width() - nodeWidth * n) / (n - 1)) : 0;
    const tallest = Math.max(1, ...layers().map((l) => l.nodes.length));
    const at = new Map<string, { x: number; y: number }>();
    layers().forEach((l, i) => {
      // Shorter columns are centred against the tallest.
      const offset = ((tallest - l.nodes.length) * (NODE_HEIGHT + NODE_GAP)) / 2;
      l.nodes.forEach((node, k) => at.set(id(i, node.key), { x: i * (nodeWidth + gap), y: offset + k * (NODE_HEIGHT + NODE_GAP) }));
    });
    return { gap, nodeWidth, at, height: tallest * (NODE_HEIGHT + NODE_GAP) - NODE_GAP, width: nodeWidth * n + gap * (n - 1) };
  });

  // Everything the active thing connects to, following the links out both ways.
  const lit = createMemo(() => {
    const a = active();
    if (!a) return null;
    const split = a.indexOf(':');
    const layer = Number(a.slice(0, split));
    const nodes = new Set([a]);
    const edges = new Set<string>();
    let frontier = new Set([a.slice(split + 1)]);
    for (let i = layer; i < links().length; i++) {
      const next = new Set<string>();
      for (const l of links()[i]!) if (frontier.has(l.from)) (next.add(l.to), edges.add(`${i}:${l.from}>${l.to}`), nodes.add(id(i + 1, l.to)));
      frontier = next;
    }
    frontier = new Set([a.slice(split + 1)]);
    for (let i = layer - 1; i >= 0; i--) {
      const next = new Set<string>();
      for (const l of links()[i]!) if (frontier.has(l.to)) (next.add(l.from), edges.add(`${i}:${l.from}>${l.to}`), nodes.add(id(i, l.from)));
      frontier = next;
    }
    return { nodes, edges };
  });

  const curve = (i: number, from: string, to: string) => {
    const { at, nodeWidth } = geometry();
    const a = at.get(id(i, from));
    const b = at.get(id(i + 1, to));
    if (!a || !b) return '';
    const x1 = a.x + nodeWidth;
    const y1 = a.y + NODE_HEIGHT / 2;
    const x2 = b.x;
    const y2 = b.y + NODE_HEIGHT / 2;
    const mid = (x1 + x2) / 2;
    return `M${x1.toFixed(1)},${y1.toFixed(1)} C${mid.toFixed(1)},${y1.toFixed(1)} ${mid.toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
  };
  const degree = (i: number, key: string) =>
    (links()[i]?.filter((l) => l.from === key).length ?? 0) + (links()[i - 1]?.filter((l) => l.to === key).length ?? 0);

  return (
    <div class="ig-network" classList={{ focused: !!lit() }}>
      <div ref={measure} class="ig-net-frame">
      <div class="ig-net-plot" style={{ height: `${geometry().height + NETWORK_HEAD}px`, width: `${geometry().width}px` }}>
        <Show when={width() > 0}>
          <For each={layers()}>
            {(layer, i) => (
              <span class={`ig-net-head ig-series-${i()}`} style={{ left: `${i() * (geometry().nodeWidth + geometry().gap)}px`, width: `${geometry().nodeWidth}px` }}>
                {layer.name}
              </span>
            )}
          </For>
          <svg class="ig-net-links" width={geometry().width} height={geometry().height} style={{ top: `${NETWORK_HEAD}px` }}>
            <For each={links()}>
              {(group, i) => (
                <For each={group}>
                  {(l) => (
                    <path
                      class={`ig-net-link ig-series-${i()}`}
                      classList={{ lit: !!lit()?.edges.has(`${i()}:${l.from}>${l.to}`) }}
                      d={curve(i(), l.from, l.to)}
                    />
                  )}
                </For>
              )}
            </For>
          </svg>
          <For each={layers()}>
            {(layer, i) => (
              <For each={layer.nodes}>
                {(node, k) => {
                  const at = () => geometry().at.get(id(i(), node.key))!;
                  const key = id(i(), node.key);
                  return (
                    <button
                      type="button"
                      class={`ig-net-node ig-series-${i()}`}
                      classList={{ lit: !!lit()?.nodes.has(key), lone: degree(i(), node.key) === 0 }}
                      style={{ left: `${at().x}px`, top: `${at().y + NETWORK_HEAD}px`, width: `${geometry().nodeWidth}px`, height: `${NODE_HEIGHT}px`, ...delay(k(), 30) }}
                      title={node.note ?? node.label}
                      onMouseEnter={() => setActive(key)}
                      onMouseLeave={() => setActive(null)}
                      onFocus={() => setActive(key)}
                      onBlur={() => setActive(null)}
                    >
                      <span class="ig-net-label">{node.label}</span>
                    </button>
                  );
                }}
              </For>
            )}
          </For>
        </Show>
      </div>
      </div>
      <p class="ig-net-hint">Point at a name to follow its links</p>
    </div>
  );
};

/** Two kinds of thing as rows and columns, with a mark wherever one links to the other. */
const Grid: Component<VisualProps> = (props) => {
  const rows = () => props.design.layers?.[0]?.nodes ?? [];
  const cols = () => props.design.layers?.[1]?.nodes ?? [];
  const linked = createMemo(() => new Map((props.design.links?.[0] ?? []).map((l) => [`${l.from}\u0000${l.to}`, l.label ?? ''])));
  // Kinds of link, like read and write, each take a colour.
  const kinds = createMemo(() => [...new Set([...linked().values()].filter(Boolean))]);
  const [hover, setHover] = createSignal<{ row: number; col: number } | null>(null);

  return (
    <div class="ig-gt-wrap">
      <Show when={kinds().length > 1}>
        <ul class="ig-series-key">
          <For each={kinds()}>
            {(kind, k) => (
              <li>
                <span class={`ig-swatch ig-series-${k()}`} />
                {kind}
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="ig-gt" style={{ '--cols': cols().length }} onMouseLeave={() => setHover(null)}>
        <span class="ig-gt-corner">
          <span>{props.design.layers?.[1]?.name} →</span>
          <span>{props.design.layers?.[0]?.name} ↓</span>
        </span>
        <For each={cols()}>
          {(col, c) => (
            <span class="ig-gt-col" classList={{ hot: hover()?.col === c() }} title={col.note ?? col.label}>
              <span>{col.label}</span>
            </span>
          )}
        </For>
        <For each={rows()}>
          {(row, r) => (
            <>
              <span class="ig-gt-row" classList={{ hot: hover()?.row === r() }} title={row.note ?? row.label}>
                {row.label}
              </span>
              <For each={cols()}>
                {(col, c) => {
                  const kind = () => linked().get(`${row.key}\u0000${col.key}`);
                  return (
                    <span
                      class="ig-gt-cell"
                      classList={{ hot: hover()?.row === r() || hover()?.col === c() }}
                      onMouseEnter={() => setHover({ row: r(), col: c() })}
                      title={kind() !== undefined ? `${row.label} · ${col.label}${kind() ? ` · ${kind()}` : ''}` : undefined}
                    >
                      <Show when={kind() !== undefined}>
                        <span class={`ig-gt-dot ig-series-${Math.max(0, kinds().indexOf(kind()!))}`} style={delay(r() + c(), 18)} />
                      </Show>
                    </span>
                  );
                }}
              </For>
            </>
          )}
        </For>
      </div>
    </div>
  );
};

const VISUALS: Record<InfographicDesign['kind'], Component<VisualProps>> = {
  figures: Figures,
  ranking: Ranking,
  share: Share,
  trend: Trend,
  timeline: Timeline,
  spans: Spans,
  steps: Steps,
  versus: Versus,
  scale: Scale,
  isotype: Isotype,
  breakdown: Isotype,
  quote: Quotes,
  profile: Profile,
  spectrum: Spectrum,
  matrix: Matrix,
  glossary: Glossary,
  cards: Cards,
  network: Network,
  grid: Grid,
};

/** Charts that tell series or slices apart by colour, so their panel stays neutral. */
const usesPalette = (d: InfographicDesign) =>
  d.kind === 'share' || d.kind === 'versus' || d.kind === 'matrix' || d.kind === 'network' || (d.subjects?.length ?? 0) > 1 ||
  (d.kind === 'grid' && new Set(d.links?.[0]?.map((l) => l.label).filter(Boolean)).size > 1);

const Poster: Component<{ design: InfographicDesign; links: Record<string, string>; tone: string; lead: boolean }> = (props) => (
  <article class={`ig-poster ig-${props.design.kind}-poster`} classList={{ wide: props.design.wide, lead: props.lead }} data-tone={props.tone}>
    <header class="ig-head">
      <h2 class="ig-title">{props.design.title}</h2>
      <Show when={props.design.subtitle}>
        <p class="ig-dek">{props.design.subtitle}</p>
      </Show>
    </header>

    <Show when={props.design.hero}>
      {(hero) => (
        <div class="ig-hero">
          <span class="ig-hero-value" classList={{ long: hero().value.length > 6 }}>{hero().value}</span>
          <Show when={hero().label}>
            <span class="ig-hero-label">{hero().label}</span>
          </Show>
        </div>
      )}
    </Show>

    <Dynamic component={VISUALS[props.design.kind]} design={props.design} links={props.links} />

    <Show when={props.design.stats.length}>
      <div class="ig-stats">
        <For each={props.design.stats}>
          {(stat) => (
            <div class="ig-stat">
              <span class="ig-stat-value">{stat.value}</span>
              <span class="ig-stat-label">{stat.label}</span>
            </div>
          )}
        </For>
      </div>
    </Show>
  </article>
);

/** Reports its child's rendered height so the masonry can place it. */
const Slot: Component<{
  observer: ResizeObserver;
  id: string;
  style: JSX.CSSProperties;
  settled: boolean;
  children: JSX.Element;
}> = (props) => {
  let ref: HTMLDivElement | undefined;
  onMount(() => props.observer.observe(ref!));
  onCleanup(() => props.observer.unobserve(ref!));
  return (
    <div ref={ref} class="ig-slot" classList={{ settled: props.settled }} data-id={props.id} style={props.style}>
      {props.children}
    </div>
  );
};

const InfographicView: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  const [width, setWidth] = createSignal(0);
  const [heights, setHeights] = createSignal<Record<string, number>>({});
  let gridRef: HTMLDivElement | undefined;

  const widthObserver = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
  const heightObserver = new ResizeObserver((entries) => {
    setHeights((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        next[(entry.target as HTMLElement).dataset.id!] = (entry.target as HTMLElement).offsetHeight;
      }
      return next;
    });
  });
  onMount(() => gridRef && widthObserver.observe(gridRef));
  onCleanup(() => {
    widthObserver.disconnect();
    heightObserver.disconnect();
  });

  /** The answer before the one on screen, or before the one still streaming in. */
  const previousSnapshot = () => {
    const id = currentSnapshotId();
    const index = messages.findIndex((m) => m.snapshotId === id);
    const earlier = index === -1 ? messages : messages.slice(0, index);
    const prev = [...earlier].reverse().find((m) => m.role === 'assistant' && m.snapshotId && m.snapshotId !== id && snapshots[m.snapshotId]);
    return prev ? snapshots[prev.snapshotId!]! : null;
  };

  const posters = createMemo(() => {
    const snap = snapshot();
    if (!snap) return [];
    const changed = computeChangedTables(previousSnapshot(), snap);
    const tables = Object.fromEntries(Object.entries(snap.tables).filter(([name, data]) => visibleTables().has(name) && data.rows.length > 0));
    const design = (name: string, data: TableData) => {
      const visual = String(data.rows[0]?._visual ?? '').trim().toLowerCase();
      if (visual === 'network' || visual === 'grid') return designPaths(name, data.schema, data.rows, visual, snap.tables);
      return designInfographic(name, data.schema, data.rows, new Set(data.foreignKeys?.map((fk) => fk.from) ?? []));
    };
    // The panels are queries over the base tables, which the table view shows; an answer from
    // before there were panels draws every table.
    const panels = Object.entries(tables).filter(([name]) => isPanel(name));
    // Before panels, tables that link to each other are also drawn as one picture of how their things
    // connect, in place of the link tables and of tables of bare names.
    if (panels.length) return finish(changed, panels.map(([name, data]) => ({ design: design(name, data) })).filter(({ design }) => design.items.length > 0));
    // While the base tables are being written, the panels drawn from them are still to come.
    if (pendingMessage()) return [];
    const relations = designRelations(tables);
    const placed = new Set<InfographicDesign>();
    const designs = Object.entries(tables)
      .flatMap(([name, data]) => {
        // Each picture goes where the first of its tables would.
        const pictures = relations.designs.filter((d) => !placed.has(d) && d.sources?.includes(name));
        pictures.forEach((d) => placed.add(d));
        const own = relations.drawn.has(name) ? [] : [design(name, data)];
        return [...pictures, ...own].map((design) => ({ design }));
      })
      .filter(({ design }) => design.items.length > 0);
    return finish(changed, designs);
  });

  /** Drops repeats, then orders the posters and gives each its tone. */
  function finish(changed: Set<string>, designs: Array<{ design: InfographicDesign }>) {
    // A table that only repeats an earlier one, as a follow-up sometimes makes, isn't shown twice.
    const seen = new Set<string>();
    const rowsOf = (d: InfographicDesign) => d.items.map((i) => `${i.label}\u0000${i.value ?? i.display}`);
    // The same numbers drawn twice, say as a chart and again as a comparison, are shown once.
    const numbersOf = (d: InfographicDesign) =>
      d.items.flatMap((i) => [i.value, ...(i.cells?.map((c) => c.value) ?? [])]).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
    // Of two that repeat each other, the full-width chart is kept.
    const kept = new Set(
      [...designs.filter((d) => d.design.wide), ...designs.filter((d) => !d.design.wide)].filter(({ design }) => {
        const numbers = numbersOf(design);
        const keys = [JSON.stringify([design.kind, rowsOf(design)]), ...(numbers.length >= SAME_NUMBERS ? [JSON.stringify(numbers)] : [])];
        if (keys.some((k) => seen.has(k))) return false;
        keys.forEach((k) => seen.add(k));
        return true;
      }),
    );
    // A grid of links a network already draws, between two of its neighbouring columns, is shown once.
    const linkKeys = (links: InfographicDesign['links']) => new Set((links ?? []).flatMap((group) => group.map((l) => `${l.from}\u0000${l.to}`)));
    const networks = designs.filter((d) => d.design.kind === 'network').map((d) => linkKeys(d.design.links));
    const repeated = (d: InfographicDesign) =>
      d.kind === 'grid' && [...linkKeys(d.links)].every((k) => networks.some((n) => n.has(k)));
    const unique = designs.filter((d) => kept.has(d) && !repeated(d.design)).filter(({ design }, _, all) => {
      // Headline figures that are only the top of a ranking beside them say nothing new.
      if (design.kind !== 'figures') return true;
      const own = rowsOf(design);
      return !all.some((other) => other.design !== design && other.design.kind !== 'figures' && own.every((r) => rowsOf(other.design).includes(r)));
    });
    // What the latest answer added leads the page, so a follow-up's panels aren't buried under earlier ones.
    // Within each, full-width posters lead, like a front-page banner.
    const isFresh = (d: InfographicDesign) => (d.sources ?? [d.table]).some((t) => changed.has(t));
    const fresh = unique.filter((p) => isFresh(p.design));
    const earlier = unique.filter((p) => !isFresh(p.design));
    // Full-width posters lead, like a front-page banner, and within each width a picture of how the subject's things connect.
    const pictures = (list: typeof unique) => list.filter((p) => p.design.kind === 'network' || p.design.kind === 'grid');
    const banner = (list: typeof unique) => {
      const wide = list.filter((p) => p.design.wide);
      const narrow = list.filter((p) => !p.design.wide);
      const first = (l: typeof unique) => [...pictures(l), ...l.filter((p) => !pictures(l).includes(p))];
      return [...first(wide), ...first(narrow)];
    };
    let hue = 0;
    return [...banner(fresh), ...banner(earlier)].map((p, i) => ({
      ...p,
      tone: usesPalette(p.design) ? 'neutral' : String(hue++ % TONES),
      lead: i === 0 && !!p.design.wide,
    }));
  }

  // Each poster drops into the currently shortest column; ones laid out like a table take as many
  // columns as they need to read, and wide ones span them all.
  const layout = createMemo(() => {
    const narrow = posters().filter((p) => !p.design.wide).length;
    const fit = Math.max(1, Math.floor((width() + POSTER_GAP) / (MIN_POSTER_WIDTH + POSTER_GAP)));
    // Only as many columns as there are posters to fill them.
    const columns = Math.max(1, Math.min(fit, narrow || 1));
    const columnWidth = (width() - POSTER_GAP * (columns - 1)) / columns;
    const columnHeights = new Array<number>(columns).fill(0);
    const measured = heights();
    const positions = new Map<string, { x: number; y: number; width: number; measured: boolean }>();
    for (const p of posters()) {
      const height = measured[p.design.table];
      const advance = (height ?? 0) + POSTER_GAP;
      const needs = Math.ceil(((p.design.minWidth ?? 0) + POSTER_GAP) / (columnWidth + POSTER_GAP));
      const span = p.design.wide ? columns : Math.max(1, Math.min(columns, needs));
      // The run of columns that is lowest at its highest point.
      let start = 0;
      let top = Infinity;
      for (let c = 0; c + span <= columns; c++) {
        const y = Math.max(...columnHeights.slice(c, c + span));
        if (y < top) (top = y), (start = c);
      }
      positions.set(p.design.table, {
        x: start * (columnWidth + POSTER_GAP),
        y: top,
        width: span * columnWidth + (span - 1) * POSTER_GAP,
        measured: height !== undefined,
      });
      columnHeights.fill(top + advance, start, start + span);
    }
    return { positions, width: width(), height: Math.max(0, Math.max(...columnHeights) - POSTER_GAP) };
  });

  return (
    <div class="infographic-view">
      <Show when={pendingMessage() && !posters().length}>
        <div class="ld-page">
          <LoadingStage />
        </div>
      </Show>
      <Show when={!pendingMessage() && !posters().length}>
        <div class="graph-empty">
          <span>Nothing to illustrate</span>
          <span class="graph-empty-hint">Tables with rows will appear as infographics</span>
        </div>
      </Show>
      <div class="ig-sheet" classList={{ hidden: !posters().length }}>
        {/* A follow-up is drawn at the top, where its posters will lead the page. */}
        <Show when={pendingMessage()}>
          <LoadingStage compact />
        </Show>
        <div ref={gridRef} class="ig-grid" style={{ height: `${layout().height}px` }}>
          <div class="ig-columns" style={{ width: `${layout().width}px` }}>
          <For each={posters()}>
            {(p) => {
              const pos = () => layout().positions.get(p.design.table);
              // Moves animate only once a poster has been placed, so it doesn't fly in from the corner.
              const [settled, setSettled] = createSignal(false);
              createEffect(() => {
                if (pos()?.measured && !settled()) requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
              });
              return (
                <Slot
                  settled={settled()}
                  observer={heightObserver}
                  id={p.design.table}
                  style={{
                    width: `${pos()?.width ?? 0}px`,
                    transform: `translate(${pos()?.x ?? 0}px, ${pos()?.y ?? 0}px)`,
                    visibility: pos()?.measured ? 'visible' : 'hidden',
                  }}
                >
                  <Poster design={p.design} links={snapshot()?.links ?? {}} tone={p.tone} lead={p.lead} />
                </Slot>
              );
            }}
          </For>
          </div>
        </div>
      </div>
    </div>
  );
};

export default InfographicView;
