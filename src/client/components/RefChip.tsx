import { type Component, createSignal, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { snapshots, currentSnapshotId, setHoveredRef } from '../stores/appStore';
import { findRowByValue } from '../utils/helpers';
import { SVG_ICONS } from '../utils/icons';

interface RefChipProps {
  value: string;
  targetTable: string;
  targetColumn: string;
  color?: string;
}

const RefChip: Component<RefChipProps> = (props) => {
  const [showPopover, setShowPopover] = createSignal(false);
  const [popoverPos, setPopoverPos] = createSignal({ x: 0, y: 0 });
  const [anchorRect, setAnchorRect] = createSignal<DOMRect | null>(null);
  const VIEWPORT_GAP = 12;
  const CHIP_GAP = 8;
  let popoverRef: HTMLDivElement | undefined;
  
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  const referencedRow = () => {
    const snap = snapshot();
    if (!snap) return null;
    return findRowByValue(snap.tables, props.targetTable, props.targetColumn, props.value);
  };
  
  const updatePopoverPosition = () => {
    const rect = anchorRect();
    if (!rect || !popoverRef) return;

    const popoverWidth = popoverRef.offsetWidth || 320;
    const popoverHeight = popoverRef.offsetHeight || 220;
    const maxX = window.innerWidth - popoverWidth - VIEWPORT_GAP;
    const left = Math.max(VIEWPORT_GAP, Math.min(rect.left, maxX));

    const belowTop = rect.bottom + CHIP_GAP;
    const aboveTop = rect.top - popoverHeight - CHIP_GAP;
    const fitsBelow = belowTop + popoverHeight <= window.innerHeight - VIEWPORT_GAP;
    const top = fitsBelow
      ? belowTop
      : Math.max(VIEWPORT_GAP, Math.min(aboveTop, window.innerHeight - popoverHeight - VIEWPORT_GAP));

    setPopoverPos({ x: left, y: top });
  };

  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();

    if (showPopover()) {
      setShowPopover(false);
      return;
    }

    setAnchorRect((e.currentTarget as HTMLElement).getBoundingClientRect());
    setShowPopover(true);
    queueMicrotask(() => updatePopoverPosition());
    requestAnimationFrame(() => updatePopoverPosition());
  };
  
  const handleClickOutside = () => {
    setShowPopover(false);
  };

  return (
    <>
      <button 
        class="ref-chip" 
        style={{ '--chip-color': props.color || 'var(--accent)' }}
        onClick={handleClick} 
        onMouseEnter={() => setHoveredRef({ table: props.targetTable, column: props.targetColumn, value: props.value })}
        onMouseLeave={() => setHoveredRef(null)}
        title={`View ${props.targetTable}`}
      >
        <SVG_ICONS.link />
        <span>{props.value}</span>
      </button>
      
      <Show when={showPopover()}>
        <Portal>
          <div class="ref-popover-backdrop" onClick={handleClickOutside} />
          <div
            ref={popoverRef}
            class="ref-popover"
            style={{
              left: `${popoverPos().x}px`,
              top: `${popoverPos().y}px`,
              '--chip-color': props.color || 'var(--accent)',
            }}
          >
            <div class="ref-popover-header">
              <span class="ref-popover-table">{props.targetTable}</span>
            </div>
            <Show when={referencedRow()} fallback={<div class="ref-popover-empty">Row not found</div>}>
              <div class="ref-popover-content">
                {Object.entries(referencedRow()!).map(([key, value]) => (
                  <div class="ref-popover-row">
                    <span class="ref-popover-key">{key}</span>
                    <span class="ref-popover-value">{String(value ?? '')}</span>
                  </div>
                ))}
              </div>
            </Show>
          </div>
        </Portal>
      </Show>
    </>
  );
};

export default RefChip;
