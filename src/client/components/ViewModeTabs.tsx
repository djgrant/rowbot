import { type Component, Show } from 'solid-js';
import { viewMode, setViewMode } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const ViewModeTabs: Component<{ show: boolean; variant?: 'desktop' | 'mobile' }> = (props) => {
  const className = () => (props.variant ? `view-mode-tabs ${props.variant}` : 'view-mode-tabs');
  return (
    <Show when={props.show}>
      <div class={className()}>
        <button
          class="view-mode-tab"
          classList={{ active: viewMode() === 'infographic' }}
          onClick={() => setViewMode('infographic')}
        >
          <SVG_ICONS.infographic />
          <span>Infographic</span>
        </button>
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
  );
};

export default ViewModeTabs;
