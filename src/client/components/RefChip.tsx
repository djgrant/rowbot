import { type Component, createSignal, Show } from 'solid-js';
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
  
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  const referencedRow = () => {
    const snap = snapshot();
    if (!snap) return null;
    return findRowByValue(snap.tables, props.targetTable, props.targetColumn, props.value);
  };
  
  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPopoverPos({ x: rect.left, y: rect.bottom + 4 });
    setShowPopover(!showPopover());
  };
  
  const handleClickOutside = () => {
    setShowPopover(false);
  };

  return (
    <>
      <button 
        class="ref-chip" 
        style={{ '--chip-color': props.color || '#4ade80' }}
        onClick={handleClick} 
        onMouseEnter={() => setHoveredRef({ table: props.targetTable, column: props.targetColumn, value: props.value })}
        onMouseLeave={() => setHoveredRef(null)}
        title={`View ${props.targetTable}`}
      >
        <SVG_ICONS.link />
        <span>{props.value}</span>
      </button>
      
      <Show when={showPopover()}>
        <div class="ref-popover-backdrop" onClick={handleClickOutside} />
        <div 
          class="ref-popover" 
          style={{ left: `${popoverPos().x}px`, top: `${popoverPos().y}px` }}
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
      </Show>
    </>
  );
};

export default RefChip;
