import { type Component, type JSX, createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { Portal } from 'solid-js/web';

interface TextCellProps {
  value: string;
  column: string;
  link?: string;
  style?: JSX.CSSProperties;
}

const VIEWPORT_GAP = 12;

/**
 * A table cell that truncates to one line. Clicking a truncated cell opens
 * its full value over the cell.
 */
const TextCell: Component<TextCellProps> = (props) => {
  const [truncated, setTruncated] = createSignal(false);
  const [open, setOpen] = createSignal(false);
  const [pos, setPos] = createSignal({ x: 0, y: 0, minWidth: 0 });
  let cellRef: HTMLTableCellElement | undefined;
  let popoverRef: HTMLDivElement | undefined;

  const measure = () => {
    if (cellRef) setTruncated(cellRef.scrollWidth > cellRef.clientWidth + 1);
  };

  // Opens over the cell, so the text reads as the cell expanding.
  const position = () => {
    if (!cellRef || !popoverRef) return;
    const rect = cellRef.getBoundingClientRect();
    const width = popoverRef.offsetWidth;
    const height = popoverRef.offsetHeight;
    const x = Math.max(VIEWPORT_GAP, Math.min(rect.left, window.innerWidth - width - VIEWPORT_GAP));
    const y = Math.max(VIEWPORT_GAP, Math.min(rect.top, window.innerHeight - height - VIEWPORT_GAP));
    setPos({ x, y, minWidth: rect.width });
  };

  const close = () => setOpen(false);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  createEffect(() => {
    if (!open()) return;
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    onCleanup(() => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
    });
  });

  const handleClick = (e: MouseEvent) => {
    measure();
    if (!truncated()) return;
    // A truncated link opens the full text first; the popover carries the link.
    e.preventDefault();
    e.stopPropagation();
    setPos({ x: 0, y: 0, minWidth: cellRef?.getBoundingClientRect().width ?? 0 });
    setOpen(true);
    requestAnimationFrame(position);
  };

  return (
    <td
      ref={cellRef}
      style={props.style}
      classList={{ 'cell-truncated': truncated() }}
      onMouseEnter={measure}
      onClick={handleClick}
    >
      <Show when={props.link} fallback={props.value}>
        <a class="cell-link" href={props.link} target="_blank" rel="noopener noreferrer">
          {props.value}
        </a>
      </Show>

      <Show when={open()}>
        <Portal>
          <div class="ref-popover-backdrop" onClick={close} onWheel={close} />
          <div
            ref={popoverRef}
            class="cell-popover"
            style={{ left: `${pos().x}px`, top: `${pos().y}px`, 'min-width': `${pos().minWidth}px` }}
          >
            <div class="cell-popover-column">{props.column}</div>
            <div class="cell-popover-value">{props.value}</div>
            <Show when={props.link}>
              <a class="cell-popover-link" href={props.link} target="_blank" rel="noopener noreferrer">
                Open on Wikipedia ↗
              </a>
            </Show>
          </div>
        </Portal>
      </Show>
    </td>
  );
};

export default TextCell;
