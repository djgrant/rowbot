import { type Component, For, Match, Show, Switch, createSignal, onCleanup } from 'solid-js';
import { messages, type Message } from '../stores/appStore';
import { sentence } from '../utils/infographic';

// The sketches take turns while an answer is worked out.
const SKETCHES = 3;
const SKETCH_MS = 2600;
const BARS = [0.42, 0.7, 0.55, 0.92, 0.64, 0.8, 0.36, 0.58];
const WAFFLE_ROWS = 6;
const WAFFLE_COLS = 12;

export const pendingMessage = () => messages.findLast((m) => m.pending);

// When each pending answer was first shown, so the clock carries on when the stage moves.
const startedAt = new Map<number, number>();
const startOf = (index: number) => {
  for (const k of startedAt.keys()) if (!messages[k]?.pending) startedAt.delete(k);
  if (!startedAt.has(index)) startedAt.set(index, Date.now());
  return startedAt.get(index)!;
};

/** What the answer is doing now, as a headline and the things it is working on. */
function stage(msg: Message | undefined): { headline: string; items: string[]; note?: string } {
  if (msg?.retry) return { headline: 'Trying that again', items: [], note: `Attempt ${msg.retry.attempt} of ${msg.retry.maxRetries}` };
  if (msg?.researching?.length) return { headline: 'Reading up on Wikipedia', items: msg.researching };
  if (msg?.drawing?.length) return { headline: 'Drawing the graphics', items: msg.drawing.map((t) => sentence(t)) };
  return { headline: 'Working out the numbers', items: [] };
}

const Bars: Component = () => (
  <div class="ld-bars">
    <For each={BARS}>{(h, i) => <span style={{ '--h': h, '--i': i() }} />}</For>
  </div>
);

const Line: Component = () => (
  <svg class="ld-line" viewBox="0 0 240 100" preserveAspectRatio="none">
    <path class="ld-line-area" d="M0,82 L34,70 L68,74 L102,52 L136,58 L170,30 L204,38 L240,14 L240,100 L0,100Z" />
    <path class="ld-line-path" d="M0,82 L34,70 L68,74 L102,52 L136,58 L170,30 L204,38 L240,14" pathLength="1" />
  </svg>
);

const Waffle: Component = () => (
  <div class="ld-waffle" style={{ '--cols': WAFFLE_COLS }}>
    <For each={Array.from({ length: WAFFLE_ROWS * WAFFLE_COLS }, (_, i) => i)}>
      {(i) => {
        const row = Math.floor(i / WAFFLE_COLS);
        const col = i % WAFFLE_COLS;
        // Bands of colour, like the slices of a share, lit in a diagonal wave.
        return <span class={`ld-cell ld-band-${Math.min(3, Math.floor(col / 3))}`} style={{ '--wave': row + col }} />;
      }}
    </For>
  </div>
);

/** A poster being drawn where the answer will appear, with what the model is doing beneath it. */
const LoadingStage: Component<{ compact?: boolean }> = (props) => {
  const [sketch, setSketch] = createSignal(0);
  const [seconds, setSeconds] = createSignal(0);
  const started = startOf(messages.findLastIndex((m) => m.pending));
  const tick = () => setSeconds(Math.floor((Date.now() - started) / 1000));
  tick();
  const timer = setInterval(tick, 1000);
  const cycle = setInterval(() => setSketch((s) => (s + 1) % SKETCHES), SKETCH_MS);
  onCleanup(() => {
    clearInterval(timer);
    clearInterval(cycle);
  });
  const now = () => stage(pendingMessage());

  return (
    <div class="ld-stage" classList={{ compact: props.compact }} role="status" aria-live="polite">
      <div class="ld-poster">
        <span class="ld-tab" />
        <span class="ld-skeleton title" />
        <span class="ld-skeleton dek" />
        <div class="ld-sketch">
          <Switch>
            <Match when={sketch() === 0}><Bars /></Match>
            <Match when={sketch() === 1}><Line /></Match>
            <Match when={sketch() === 2}><Waffle /></Match>
          </Switch>
        </div>
      </div>
      <div class="ld-status">
        <p class="ld-headline">
          {now().headline}
          <span class="ld-dots"><span>.</span><span>.</span><span>.</span></span>
        </p>
        <Show when={now().items.length}>
          <ul class="ld-items">
            <For each={now().items}>{(item, i) => <li style={{ '--i': i() }}>{item}</li>}</For>
          </ul>
        </Show>
        <p class="ld-meta">
          <Show when={now().note}>{(note) => <>{note()} · </>}</Show>
          {seconds()}s
        </p>
      </div>
    </div>
  );
};

export default LoadingStage;
