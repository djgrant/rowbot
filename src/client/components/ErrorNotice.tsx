import { type Component, Show } from 'solid-js';
import { messages, snapshots } from '../stores/appStore';

/** Why the latest answer failed, if it did; cleared by the next question. */
export const latestError = () => {
  const last = messages.findLast((m) => m.role === 'assistant');
  if (!last || last.pending) return undefined;
  return last.error || (last.snapshotId ? snapshots[last.snapshotId]?.execution?.error : undefined);
};

/** The latest answer's failure, set where its panels would have appeared. */
const ErrorNotice: Component = () => (
  <Show when={latestError()}>
    {(error) => (
      <div class="ld-error" role="alert">
        <span class="ld-error-mark" />
        <span>
          That answer couldn't be drawn
          <span class="ld-error-detail">{error()}</span>
        </span>
      </div>
    )}
  </Show>
);

export default ErrorNotice;
