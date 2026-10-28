import { type Component, For, Show } from 'solid-js';
import { messages, type Message } from '../stores/appStore';
import { PANEL_PREFIX, sentence } from '../utils/infographic';

// Faint outlines of the panels to come, in the places they will take.
const GHOSTS = 3;

export const pendingMessage = () => messages.findLast((m) => m.pending);

/** What the answer is doing now, and the things it is working on. */
function stage(msg: Message | undefined): { headline: string; items: string[] } {
  if (msg?.retry) return { headline: `Trying that again, attempt ${msg.retry.attempt} of ${msg.retry.maxRetries}`, items: [] };
  if (msg?.researching?.length) return { headline: 'Reading Wikipedia', items: msg.researching };
  const made = (panels: boolean) => (msg?.drawing ?? []).filter((t) => t.startsWith(PANEL_PREFIX) === panels).map((t) => sentence(t.replace(PANEL_PREFIX, '')));
  if (msg?.designing) return { headline: 'Drawing the panels', items: made(true) };
  if (msg?.drawing?.length) return { headline: 'Modelling the data', items: made(false) };
  return { headline: 'Working out the answer', items: [] };
}

const Status: Component = () => {
  const now = () => stage(pendingMessage());
  return (
    <p class="ld-status">
      <span class="ld-pulse" />
      {/* Keyed on the text, so each new step fades in. */}
      <Show when={`${now().headline}\u0000${now().items.join('\u0000')}`} keyed>
        <span class="ld-step">
          {now().headline}
          <Show when={now().items.length}>
            <span class="ld-items">{now().items.join(' · ')}</span>
          </Show>
        </span>
      </Show>
    </p>
  );
};

/** Where the answer will appear: faint panels with a slow sheen, and a line saying what's happening. */
const LoadingStage: Component<{ compact?: boolean }> = (props) => (
  <div class="ld-stage" classList={{ compact: props.compact }} role="status" aria-live="polite">
    <Status />
    <Show when={!props.compact}>
      <div class="ld-ghosts">
        <For each={Array.from({ length: GHOSTS }, (_, i) => i)}>
          {(i) => (
            <div class="ld-ghost" style={{ '--i': i }}>
              <span class="ld-bar tab" />
              <span class="ld-bar title" />
              <span class="ld-bar dek" />
              <span class="ld-block" />
            </div>
          )}
        </For>
      </div>
    </Show>
  </div>
);

export default LoadingStage;
