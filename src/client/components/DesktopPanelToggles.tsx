import { type Component } from 'solid-js';
import {
  hasShownPanels,
  desktopTablesPanelVisible,
  desktopHistoryPanelVisible,
  setDesktopPanelVisibility,
} from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const DesktopPanelToggles: Component = () => {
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

  return (
    <div class="desktop-panel-toggles">
      <button
        class="panel-toggle-btn"
        classList={{ active: hasShownPanels() && desktopTablesPanelVisible() }}
        onClick={toggleTablesPanel}
        title="Toggle tables panel"
      >
        <SVG_ICONS.tablesIcon />
      </button>
      <button
        class="panel-toggle-btn"
        classList={{ active: hasShownPanels() && desktopHistoryPanelVisible() }}
        onClick={toggleHistoryPanel}
        title="Toggle history panel"
      >
        <SVG_ICONS.historyIcon />
      </button>
    </div>
  );
};

export default DesktopPanelToggles;
