import { type Component, Show, createMemo } from 'solid-js';
import { viewMode, setViewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import { buildGraphData } from '../utils/helpers';
import { SVG_ICONS } from '../utils/icons';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';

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
      <Show when={snapshot() && hasRelationships()}>
        <div class="view-mode-tabs">
          <button
            class="view-mode-tab"
            classList={{ active: viewMode() === 'table' }}
            onClick={() => setViewMode('table')}
          >
            <SVG_ICONS.table />
            <span>Table</span>
          </button>
          <button
            class="view-mode-tab"
            classList={{ active: viewMode() === 'graph' }}
            onClick={() => setViewMode('graph')}
          >
            <SVG_ICONS.graph />
            <span>Graph</span>
          </button>
        </div>
      </Show>
      
      <Show when={viewMode() === 'table'} fallback={<GraphView />}>
        <TableViewer />
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
