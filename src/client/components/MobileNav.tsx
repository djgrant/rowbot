import { type Component } from 'solid-js';
import { setMobileTablePanelOpen, setMobileChatPanelOpen, mobileTablePanelOpen, mobileChatPanelOpen } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const MobileNav: Component = () => {
  const toggleTablesPanel = () => {
    setMobileChatPanelOpen(false);
    setMobileTablePanelOpen(!mobileTablePanelOpen());
  };

  const toggleLogsPanel = () => {
    setMobileTablePanelOpen(false);
    setMobileChatPanelOpen(!mobileChatPanelOpen());
  };

  return (
    <div class="mobile-nav-buttons" id="mobile-nav-buttons">
      <button
        class="mobile-nav-btn"
        id="tables-nav-btn"
        title="Tables"
        classList={{ active: mobileTablePanelOpen() }}
        onClick={toggleTablesPanel}
      >
        <SVG_ICONS.tablesIcon />
      </button>
      <button
        class="mobile-nav-btn"
        id="logs-nav-btn"
        title="Log"
        classList={{ active: mobileChatPanelOpen() }}
        onClick={toggleLogsPanel}
      >
        <SVG_ICONS.logsIcon />
      </button>
    </div>
  );
};

export default MobileNav;
