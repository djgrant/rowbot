import { type Component, onMount, onCleanup } from 'solid-js';
import { hasShownPanels, showSidePanels, setMobileTablePanelOpen, mobileTablePanelOpen, setCmdActive, setMobileInputOpen, setHintState, adjustTableViewerPadding, rememberedInputState, setRememberedInputState, inputAreaClass, setInputAreaClass, currentSnapshotId, SIDEBAR_AUTO_OPEN_BREAKPOINT, mobileChatPanelOpen, setMobileChatPanelOpen } from './stores/appStore';
import MobileNav from './components/MobileNav';
import TablePanel from './components/TablePanel';
import ChatPanel from './components/ChatPanel';
import ViewerPanel from './components/ViewerPanel';
import './styles.css';

const App: Component = () => {
  let ws: WebSocket | null = null;
  let previousWidth = typeof window !== 'undefined' ? window.innerWidth : 0;

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) {
      setHintState('cmd', true);
      setCmdActive(true);
    }
  };

  const handleKeyUp = (e: KeyboardEvent) => {
    if (!e.metaKey && !e.ctrlKey) {
      setHintState('cmd', false);
      setCmdActive(false);
    }
  };

  const handleResize = () => {
    // Close mobile input modal on desktop
    if (window.innerWidth > 768) {
      setMobileInputOpen(false);
      document.body.classList.remove('mobile-input-open');
      const remembered = rememberedInputState();
      if (remembered) {
        setInputAreaClass(remembered);
        setRememberedInputState(null);
      } else if (inputAreaClass() === '' || inputAreaClass() === 'mobile-input-modal') {
        // If panels are shown, position at bottom; otherwise centered
        setInputAreaClass(hasShownPanels() || currentSnapshotId() ? 'bottom' : 'centered');
      }
    }

    const crossedIntoDesktop =
      previousWidth < SIDEBAR_AUTO_OPEN_BREAKPOINT &&
      window.innerWidth >= SIDEBAR_AUTO_OPEN_BREAKPOINT;

    if (crossedIntoDesktop && currentSnapshotId()) {
      showSidePanels();
      setMobileTablePanelOpen(false);
      setMobileChatPanelOpen(false);
    }

    previousWidth = window.innerWidth;
    adjustTableViewerPadding();
  };

  onMount(() => {
    previousWidth = window.innerWidth;
    // Live reload in development
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      ws = new WebSocket(`ws://${location.host}`);
      ws.onmessage = (event) => {
        if (event.data === 'reload') {
          console.log('Reloading due to file change...');
          location.reload();
        }
      };
      ws.onerror = () => console.log('Live reload disconnected');
    }

    // Add global event listeners
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('resize', handleResize);
  });

  onCleanup(() => {
    document.removeEventListener('keydown', handleKeyDown);
    document.removeEventListener('keyup', handleKeyUp);
    window.removeEventListener('resize', handleResize);
  });

  const handleOverlayClick = () => {
    setMobileTablePanelOpen(false);
    setMobileChatPanelOpen(false);
  };

  return (
    <>
      <div class="mobile-header-bg" />
      <MobileNav />

      <div
        class="mobile-overlay"
        classList={{ active: mobileTablePanelOpen() || mobileChatPanelOpen() }}
        onClick={handleOverlayClick}
      />

      <ViewerPanel />
      <TablePanel />
      <ChatPanel />
    </>
  );
};

export default App;
