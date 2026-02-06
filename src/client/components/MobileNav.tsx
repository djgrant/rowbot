import { type Component } from 'solid-js';
import { setMobileTablePanelOpen, mobileTablePanelOpen, viewMode, setViewMode } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const MobileNav: Component = () => {
  const toggleTablesPanel = () => {
    setMobileTablePanelOpen(!mobileTablePanelOpen());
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
        title="Toggle drawer"
        classList={{ active: mobileTablePanelOpen() }}
        onClick={toggleTablesPanel}
      >
        <SVG_ICONS.tablesIcon />
      </button>
    </div>
  );
};

export default MobileNav;
