import { type Component } from 'solid-js';
import { setMobileTablePanelOpen, setMobileChatPanelOpen, mobileTablePanelOpen, mobileChatPanelOpen, showSidePanels } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const MobileNav: Component = () => {
  const scrollChatToBottom = () => {
    const messagesEl = document.getElementById('messages');
    const panelContent = messagesEl?.parentElement;
    if (panelContent) {
      panelContent.scrollTo({ top: panelContent.scrollHeight });
    }
  };

  const toggleTablesPanel = () => {
    const isOpen = mobileTablePanelOpen();
    setMobileChatPanelOpen(false);
    setMobileTablePanelOpen(!isOpen);
    if (window.innerWidth > 768) {
      showSidePanels();
    }
  };

  const toggleLogsPanel = () => {
    const isOpen = mobileChatPanelOpen();
    setMobileTablePanelOpen(false);
    setMobileChatPanelOpen(!isOpen);
    if (!isOpen) {
      requestAnimationFrame(scrollChatToBottom);
    }
    if (window.innerWidth > 768) {
      showSidePanels();
    }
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
