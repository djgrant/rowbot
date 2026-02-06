import { type Component, Show, createSignal, onCleanup, onMount } from 'solid-js';
import {
  hasShownPanels,
  desktopTablesPanelVisible,
  desktopHistoryPanelVisible,
  setDesktopPanelVisibility,
  currentSnapshotId,
} from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const DesktopPanelToggles: Component = () => {
  const [isDesktop, setIsDesktop] = createSignal(
    typeof window !== 'undefined' ? window.innerWidth >= 769 : false,
  );
  const [hoveredBtn, setHoveredBtn] = createSignal<'tables' | 'history' | null>(
    null,
  );

  const handleResize = () => setIsDesktop(window.innerWidth >= 769);

  onMount(() => {
    window.addEventListener('resize', handleResize);
  });

  onCleanup(() => {
    window.removeEventListener('resize', handleResize);
  });

  const toggleTablesPanel = () => {
    const nextTables = hasShownPanels() ? !desktopTablesPanelVisible() : true;
    const nextHistory = hasShownPanels() ? desktopHistoryPanelVisible() : false;
    setDesktopPanelVisibility(nextTables, nextHistory);
  };

  const toggleHistoryPanel = () => {
    const nextHistory = hasShownPanels() ? !desktopHistoryPanelVisible() : true;
    const nextTables = hasShownPanels() ? desktopTablesPanelVisible() : false;
    setDesktopPanelVisibility(nextTables, nextHistory);
  };

  const getContainerStyle = () =>
    ({
      display: 'flex',
      'flex-direction': 'row',
      'align-items': 'center',
      height: '38px',
      gap: '4px',
      position: 'fixed',
      right: hasShownPanels() ? '16px' : 'var(--layout-gutter)',
      top: '16px',
      'z-index': '80',
      background: 'rgba(20, 20, 20, 0.6)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      'border-radius': '8px',
      padding: '4px 3px',
      margin: '0',
      'box-shadow': '0 4px 12px rgba(0, 0, 0, 0.15)',
      'backdrop-filter': 'blur(16px)',
      '-webkit-backdrop-filter': 'blur(16px)',
      transition: 'right 0.4s ease, top 0.4s ease',
    }) as const;

  const getButtonStyle = (key: 'tables' | 'history', active: boolean) => {
    const hovered = hoveredBtn() === key;
    let bg = 'transparent';
    let color = 'var(--text-dim)';
    if (active) {
      bg = 'var(--accent-dim)';
      color = 'var(--accent)';
    } else if (hovered) {
      bg = 'var(--surface2)';
      color = 'var(--text)';
    }
    return {
      display: 'flex',
      width: '30px',
      height: '30px',
      'flex': '0 0 30px',
      'align-items': 'center',
      'justify-content': 'center',
      background: bg,
      border: '0',
      'border-radius': '6px',
      margin: '0',
      color,
      'line-height': '1',
      cursor: 'pointer',
      transition: 'background 0.2s, color 0.2s',
      padding: '0',
    } as const;
  };

  return (
    <Show when={isDesktop() && !!currentSnapshotId()}>
      <div style={getContainerStyle()}>
        <button
          style={getButtonStyle('tables', hasShownPanels() && desktopTablesPanelVisible())}
          onMouseEnter={() => setHoveredBtn('tables')}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={toggleTablesPanel}
          title="Toggle tables panel"
        >
          <SVG_ICONS.tablesIcon />
        </button>
        <button
          style={getButtonStyle('history', hasShownPanels() && desktopHistoryPanelVisible())}
          onMouseEnter={() => setHoveredBtn('history')}
          onMouseLeave={() => setHoveredBtn(null)}
          onClick={toggleHistoryPanel}
          title="Toggle history panel"
        >
          <SVG_ICONS.historyIcon />
        </button>
      </div>
    </Show>
  );
};

export default DesktopPanelToggles;
