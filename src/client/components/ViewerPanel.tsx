import { type Component, Show, createMemo } from 'solid-js';
import { viewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import Logo from './Logo';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';
import ViewModeTabs from './ViewModeTabs';
import WelcomeScreen from './WelcomeScreen';
import CenteredContainer from './CenteredContainer';
import DesktopPanelToggles from './DesktopPanelToggles';

const ViewerPanel: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  // Show tabs if there are any tables (even just one)
  const hasTables = createMemo(() => {
    const snap = snapshot();
    return !!snap && Object.keys(snap.tables).length > 0;
  });

  return (
    <div
      id="viewer-panel"
      class="panel"
      classList={{ 'viewer-empty': !hasTables() }}
    >
      <div class="viewer-header">
        <Logo />
        <div class="viewer-header-controls">
          <div class="viewer-tabs-slot" classList={{ hidden: !hasTables() }}>
            <ViewModeTabs show={true} variant="desktop" />
          </div>
          <DesktopPanelToggles />
        </div>
      </div>
      <Show
        when={hasTables()}
        fallback={
          <CenteredContainer
            outerClassName="viewer-empty-center"
            className="viewer-empty-content"
            minHeightClass="min-h-screen"
            offsetRatio={0.05}
          >
            <WelcomeScreen />
          </CenteredContainer>
        }
      >
        <Show when={viewMode() === 'table'} fallback={<GraphView showTabs={true} />}>
          <TableViewer showTabs={true} />
        </Show>
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
