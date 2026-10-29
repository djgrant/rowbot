import { type Component } from 'solid-js';
import { setMobileTablePanelOpen, mobileTablePanelOpen, viewMode, setViewMode, setMobileChatPanelOpen, mobileChatPanelOpen } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const MobileNav: Component = () => {
  const toggleTablesPanel = () => {
    const next = !mobileTablePanelOpen();
    setMobileTablePanelOpen(next);
    if (next) setMobileChatPanelOpen(false);
  };

  const toggleHistoryPanel = () => {
    const next = !mobileChatPanelOpen();
    setMobileChatPanelOpen(next);
    if (next) setMobileTablePanelOpen(false);
  };

  const toggleViewMode = () => {
    setViewMode(viewMode() === 'table' ? 'graph' : 'table');
  };

  return (
    <div class="mobile-nav-buttons" id="mobile-nav-buttons">
      <button
        class="mobile-nav-btn graph-btn"
        classList={{ active: viewMode() === 'graph' }}
        onClick={toggleViewMode}
        title="Toggle graph view"
      >
        <SVG_ICONS.graph />
      </button>
      <button
        class="mobile-nav-btn drawer-btn"
        id="tables-nav-btn"
        title="Toggle tables"
        classList={{ active: mobileTablePanelOpen() }}
        onClick={toggleTablesPanel}
      >
        <SVG_ICONS.tablesIcon />
      </button>
      <button
        class="mobile-nav-btn drawer-btn"
        id="history-nav-btn"
        title="Toggle history"
        classList={{ active: mobileChatPanelOpen() }}
        onClick={toggleHistoryPanel}
      >
        <SVG_ICONS.historyIcon />
      </button>
    </div>
  );
};

export default MobileNav;
