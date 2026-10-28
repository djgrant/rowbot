import { type Component, For, Show, Switch, Match, createMemo } from 'solid-js';
import { snapshots, currentSnapshotId, visibleTables } from '../stores/appStore';
import { getTableColor } from '../utils/helpers';
import { designInfographic, type InfographicDesign, type InfographicItem } from '../utils/infographic';

const DONUT_RADIUS = 70;
const DONUT_STROKE = 28;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;
const WAFFLE_MAX_DOTS = 40;

const Label: Component<{ text: string; links: Record<string, string> }> = (props) => (
  <Show when={props.links[props.text]} fallback={<span>{props.text}</span>}>
    {(href) => (
      <a href={href()} target="_blank" rel="noopener noreferrer">
        {props.text}
      </a>
    )}
  </Show>
);

const Details: Component<{ item: InfographicItem }> = (props) => (
  <Show when={props.item.details.length}>
    <div class="ig-details">
      <For each={props.item.details}>
        {(d) => (
          <span class="ig-detail">
            <span class="ig-detail-label">{d.label}</span> {d.value}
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
            <Details item={item} />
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
        <text x="100" y="98" class="ig-donut-value">{Math.round((lead()?.ratio ?? 0) * 100)}%</text>
        <text x="100" y="120" class="ig-donut-caption">{lead()?.label}</text>
      </svg>
      <ul class="ig-legend">
        <For each={segments()}>
          {(s) => (
            <li class="ig-legend-row">
              <span class="ig-swatch" style={{ opacity: s.opacity }} />
              <span class="ig-legend-pct">{Math.round(s.item.ratio * 100)}%</span>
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
              <Details item={item} />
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
          </div>
        )}
      </For>
      <Show when={perDot() > 1}>
        <span class="ig-footnote">● = {perDot()} entries</span>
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
          <Details item={item} />
        </div>
      )}
    </For>
  </div>
);

const Poster: Component<{ design: InfographicDesign; color: string; links: Record<string, string> }> = (props) => (
  <article class="ig-poster" classList={{ [`ig-${props.design.kind}-poster`]: true }} style={{ '--ig-color': props.color }}>
    <header class="ig-header">
      <span class="ig-kicker">
        {props.design.measure ? `By ${props.design.measure}` : 'At a glance'}
      </span>
      <h2 class="ig-title">{props.design.title}</h2>
    </header>

    <Show when={props.design.hero}>
      {(hero) => (
        <div class="ig-hero">
          <span class="ig-hero-value">{hero().value}</span>
          <span class="ig-hero-label">{hero().label}</span>
        </div>
      )}
    </Show>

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

const InfographicView: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];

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

  return (
    <div class="infographic-view">
      <Show
        when={posters().length}
        fallback={
          <div class="graph-empty">
            <span>Nothing to illustrate</span>
            <span class="graph-empty-hint">Tables with rows will appear as infographics</span>
          </div>
        }
      >
        <div class="ig-grid">
          <For each={posters()}>
            {(p) => <Poster design={p.design} color={p.color} links={snapshot()?.links ?? {}} />}
          </For>
        </div>
      </Show>
    </div>
  );
};

export default InfographicView;
