import { type Component, Show, createMemo } from 'solid-js';
import { viewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import { buildGraphData } from '../utils/helpers';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';
import ViewModeTabs from './ViewModeTabs';

const ViewerPanel: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  // Show tabs if there are any tables (even just one)
  const hasTables = createMemo(() => {
    const snap = snapshot();
    return !!snap && Object.keys(snap.tables).length > 0;
  });

  return (
    <div id="viewer-panel" class="panel">
      <ViewModeTabs show={hasTables()} variant="desktop" />
      <Show when={viewMode() === 'table'} fallback={<GraphView showTabs={hasTables()} />}>
        <TableViewer showTabs={hasTables()} />
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
