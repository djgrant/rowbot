import { type Component, Show, createMemo } from 'solid-js';
import { viewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import { buildGraphData } from '../utils/helpers';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';
import ViewModeTabs from './ViewModeTabs';
import WelcomeScreen from './WelcomeScreen';
import CenteredContainer from './CenteredContainer';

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
        <ViewModeTabs show={true} variant="desktop" />
        <Show when={viewMode() === 'table'} fallback={<GraphView showTabs={true} />}>
          <TableViewer showTabs={true} />
        </Show>
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
