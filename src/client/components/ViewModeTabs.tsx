import { type Component, Show } from 'solid-js';
import { viewMode, setViewMode, hasShownPanels, setHasShownPanels } from '../stores/appStore';
import { SVG_ICONS } from '../utils/icons';

const ViewModeTabs: Component<{ show: boolean; variant?: 'desktop' | 'mobile' }> = (props) => {
  const className = () => (props.variant ? `view-mode-tabs ${props.variant}` : 'view-mode-tabs');
  return (
    <Show when={props.show}>
      <div class={className()}>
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
        <button
          class="view-mode-drawer-btn"
          classList={{ active: hasShownPanels() }}
          onClick={() => setHasShownPanels(!hasShownPanels())}
          title="Toggle drawer"
        >
          <SVG_ICONS.tablesIcon />
        </button>
      </div>
    </Show>
  );
};

export default ViewModeTabs;
