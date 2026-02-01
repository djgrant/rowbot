import { type Component } from 'solid-js';
import InputArea from './InputArea';
import TableViewer from './TableViewer';

const ViewerPanel: Component = () => {
  return (
    <div id="viewer-panel" class="panel">
      <TableViewer />
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
