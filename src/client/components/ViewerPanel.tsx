import { type Component, Show, createMemo } from 'solid-js';
import { viewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import { buildGraphData } from '../utils/helpers';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';
import ViewModeTabs from './ViewModeTabs';

const ViewerPanel: Component = () => {
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  // Memoize relationship check to avoid rebuilding graph data on every render
  const hasRelationships = createMemo(() => {
    const snap = snapshot();
    if (!snap) return false;
    const graph = buildGraphData(snap.tables);
    return graph.edges.length > 0;
  });

  return (
    <div id="viewer-panel" class="panel">
      <ViewModeTabs show={!!(snapshot() && hasRelationships())} variant="desktop" />
      <Show when={viewMode() === 'table'} fallback={<GraphView showTabs={!!(snapshot() && hasRelationships())} />}>
        <TableViewer showTabs={!!(snapshot() && hasRelationships())} />
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
