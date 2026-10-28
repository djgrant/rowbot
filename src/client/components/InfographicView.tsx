import { type Component, type JSX, For, Show, Switch, Match, createMemo, createSignal, onCleanup, onMount } from 'solid-js';
import { snapshots, currentSnapshotId, visibleTables } from '../stores/appStore';
import { getTableColor } from '../utils/helpers';
import { designInfographic, type InfographicDesign, type InfographicItem } from '../utils/infographic';

const DONUT_RADIUS = 70;
const DONUT_STROKE = 28;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;
const WAFFLE_MAX_DOTS = 40;
const MIN_POSTER_WIDTH = 440;
const POSTER_GAP = 24;

const percent = (ratio: number) => {
  const pct = ratio * 100;
  return `${pct > 0 && pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
};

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

const Ranking: Component<{ design: InfographicDesign; links: Record<string, string> }> = (props) => (
  <ol class="ig-ranking">
    <For each={props.design.items}>
      {(item, i) => (
        <li class="ig-rank-row" style={{ '--ratio': item.ratio, '--delay': `${i() * 60}ms` }}>
          <span class="ig-rank-num">{String(i() + 1).padStart(2, '0')}</span>
          <div class="ig-rank-body">
            <div class="ig-rank-head">
              <span class="ig-rank-label"><Label text={item.label} links={props.links} /></span>
              <span class="ig-rank-value">{item.display}</span>
            </div>
            <div class="ig-bar"><div class="ig-bar-fill" /></div>
            <Details item={item} links={props.links} />
          </div>
        </li>
      )}
    </For>
  </ol>
);

const Share: Component<{ design: InfographicDesign; links: Record<string, string> }> = (props) => {
  // Each segment starts where the previous ended.
  const segments = createMemo(() => {
    let offset = 0;
    return props.design.items.map((item, i) => {
      const length = item.ratio * DONUT_CIRCUMFERENCE;
      const segment = { item, length, offset, opacity: 1 - (i / props.design.items.length) * 0.75 };
      offset += length;
      return segment;
    });
  });
  const lead = () => props.design.items[0];

  return (
    <div class="ig-share">
      <svg class="ig-donut" viewBox="0 0 200 200">
        <circle cx="100" cy="100" r={DONUT_RADIUS} class="ig-donut-track" stroke-width={DONUT_STROKE} />
        <For each={segments()}>
          {(s) => (
            <circle
              cx="100"
              cy="100"
              r={DONUT_RADIUS}
              class="ig-donut-segment"
              stroke-width={DONUT_STROKE}
              stroke-opacity={s.opacity}
              stroke-dasharray={`${Math.max(s.length - 2, 0)} ${DONUT_CIRCUMFERENCE}`}
              stroke-dashoffset={-s.offset}
              transform="rotate(-90 100 100)"
            />
          )}
        </For>
        <text x="100" y="98" class="ig-donut-value">{percent(lead()?.ratio ?? 0)}</text>
        <text x="100" y="120" class="ig-donut-caption">{lead()?.label}</text>
      </svg>
      <ul class="ig-legend">
        <For each={segments()}>
          {(s) => (
            <li class="ig-legend-row">
              <span class="ig-swatch" style={{ opacity: s.opacity }} />
              <span class="ig-legend-pct">{percent(s.item.ratio)}</span>
              <span class="ig-legend-label"><Label text={s.item.label} links={props.links} /></span>
              <span class="ig-legend-value">{s.item.display}</span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
};

const Timeline: Component<{ design: InfographicDesign; links: Record<string, string> }> = (props) => {
  const hasMeasure = () => props.design.items.some((i) => i.ratio !== 1);
  return (
    <ol class="ig-timeline">
      <For each={props.design.items}>
        {(item, i) => (
          <li class="ig-tl-row" style={{ '--ratio': item.ratio, '--delay': `${i() * 60}ms` }}>
            <span class="ig-tl-marker" />
            <div class="ig-tl-body">
              <span class="ig-tl-label"><Label text={item.label} links={props.links} /></span>
              <Show when={hasMeasure()}>
                <div class="ig-tl-measure">
                  <div class="ig-bar"><div class="ig-bar-fill" /></div>
                  <span class="ig-tl-value">{item.display}</span>
                </div>
              </Show>
              <Details item={item} links={props.links} />
            </div>
          </li>
        )}
      </For>
    </ol>
  );
};

const Breakdown: Component<{ design: InfographicDesign; links: Record<string, string> }> = (props) => {
  const total = () => props.design.items.reduce((sum, i) => sum + (i.value ?? 0), 0);
  // Scale down when there are too many rows to draw one dot each.
  const perDot = () => Math.max(1, Math.ceil(total() / WAFFLE_MAX_DOTS));
  return (
    <div class="ig-breakdown">
      <For each={props.design.items}>
        {(item, i) => (
          <div class="ig-bd-row">
            <div class="ig-bd-head">
              <span class="ig-bd-label"><Label text={item.label} links={props.links} /></span>
              <span class="ig-bd-value">{item.display}</span>
            </div>
            <div class="ig-dots">
              <For each={Array.from({ length: Math.ceil((item.value ?? 0) / perDot()) })}>
                {(_, d) => <span class="ig-dot" style={{ '--delay': `${(i() * 4 + d()) * 25}ms` }} />}
              </For>
            </div>
            <Details item={item} links={props.links} />
          </div>
        )}
      </For>
      <Show when={perDot() > 1}>
        <span class="ig-footnote">● = {perDot()}</span>
      </Show>
    </div>
  );
};

const Cards: Component<{ design: InfographicDesign; links: Record<string, string> }> = (props) => (
  <div class="ig-cards">
    <For each={props.design.items}>
      {(item, i) => (
        <div class="ig-card" style={{ '--delay': `${i() * 50}ms` }}>
          <span class="ig-card-index">{String(i() + 1).padStart(2, '0')}</span>
          <span class="ig-card-label"><Label text={item.label} links={props.links} /></span>
          <Details item={item} links={props.links} />
        </div>
      )}
    </For>
  </div>
);

const Poster: Component<{ design: InfographicDesign; color: string; links: Record<string, string> }> = (props) => (
  <article class="ig-poster" classList={{ [`ig-${props.design.kind}-poster`]: true }} style={{ '--ig-color': props.color }}>
    <header class="ig-header">
      <Show when={props.design.measure}>
        <span class="ig-kicker">{props.design.measure}</span>
      </Show>
      <h2 class="ig-title">{props.design.title}</h2>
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

    <Switch>
      <Match when={props.design.kind === 'ranking'}>
        <Ranking design={props.design} links={props.links} />
      </Match>
      <Match when={props.design.kind === 'share'}>
        <Share design={props.design} links={props.links} />
      </Match>
      <Match when={props.design.kind === 'timeline'}>
        <Timeline design={props.design} links={props.links} />
      </Match>
      <Match when={props.design.kind === 'breakdown'}>
        <Breakdown design={props.design} links={props.links} />
      </Match>
      <Match when={props.design.kind === 'cards'}>
        <Cards design={props.design} links={props.links} />
      </Match>
    </Switch>
  </article>
);

/** Reports its child's rendered height so the masonry can place it. */
const Slot: Component<{
  observer: ResizeObserver;
  id: string;
  style: JSX.CSSProperties;
  children: JSX.Element;
}> = (props) => {
  let ref: HTMLDivElement | undefined;
  onMount(() => props.observer.observe(ref!));
  onCleanup(() => props.observer.unobserve(ref!));
  return (
    <div ref={ref} class="ig-slot" data-id={props.id} style={props.style}>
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

  const posters = createMemo(() => {
    const snap = snapshot();
    if (!snap) return [];
    const names = Object.keys(snap.tables);
    return Object.entries(snap.tables)
      .filter(([name, data]) => visibleTables().has(name) && data.rows.length > 0)
      .map(([name, data]) => ({
        color: getTableColor(names, name),
        design: designInfographic(
          name,
          data.schema,
          data.rows,
          new Set(data.foreignKeys?.map((fk) => fk.from) ?? []),
        ),
      }));
  });

  // Each poster drops into the currently shortest column.
  const layout = createMemo(() => {
    const w = width();
    const columns = Math.max(1, Math.floor((w + POSTER_GAP) / (MIN_POSTER_WIDTH + POSTER_GAP)));
    const columnWidth = (w - POSTER_GAP * (columns - 1)) / columns;
    const columnHeights = new Array<number>(columns).fill(0);
    const measured = heights();
    const positions = new Map<string, { x: number; y: number; measured: boolean }>();
    for (const p of posters()) {
      const column = columnHeights.indexOf(Math.min(...columnHeights));
      const height = measured[p.design.table];
      positions.set(p.design.table, {
        x: column * (columnWidth + POSTER_GAP),
        y: columnHeights[column]!,
        measured: height !== undefined,
      });
      columnHeights[column]! += (height ?? 0) + POSTER_GAP;
    }
    return { columnWidth, positions, height: Math.max(0, Math.max(...columnHeights) - POSTER_GAP) };
  });

  return (
    <div class="infographic-view">
      <Show when={!posters().length}>
        <div class="graph-empty">
          <span>Nothing to illustrate</span>
          <span class="graph-empty-hint">Tables with rows will appear as infographics</span>
        </div>
      </Show>
      <div ref={gridRef} class="ig-grid" style={{ height: `${layout().height}px` }}>
        <For each={posters()}>
          {(p) => {
            const pos = () => layout().positions.get(p.design.table);
            return (
              <Slot
                observer={heightObserver}
                id={p.design.table}
                style={{
                  width: `${layout().columnWidth}px`,
                  transform: `translate(${pos()?.x ?? 0}px, ${pos()?.y ?? 0}px)`,
                  visibility: pos()?.measured ? 'visible' : 'hidden',
                }}
              >
                <Poster design={p.design} color={p.color} links={snapshot()?.links ?? {}} />
              </Slot>
            );
          }}
        </For>
      </div>
    </div>
  );
};

export default InfographicView;
