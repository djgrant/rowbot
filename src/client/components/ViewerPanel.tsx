import { type Component, Show, Switch, Match, createMemo } from 'solid-js';
import { viewMode, snapshots, currentSnapshotId } from '../stores/appStore';
import Logo from './Logo';
import InputArea from './InputArea';
import TableViewer from './TableViewer';
import GraphView from './GraphView';
import InfographicView from './InfographicView';
import ViewModeTabs from './ViewModeTabs';
import WelcomeScreen from './WelcomeScreen';
import CenteredContainer from './CenteredContainer';
import DesktopPanelToggles from './DesktopPanelToggles';
import LoadingStage, { pendingMessage } from './LoadingStage';
import ErrorNotice, { latestError } from './ErrorNotice';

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
          // The first answer is drawn where its posters will appear.
          <Show
            when={pendingMessage() || latestError()}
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
            {/* Set in the infographic's own frame, so nothing moves when its first posters arrive. */}
            <Show
              when={viewMode() === 'infographic'}
              fallback={
                <div class="ld-page">
                  <ErrorNotice />
                  <Show when={pendingMessage()}>
                    <LoadingStage />
                  </Show>
                </div>
              }
            >
              <div class="infographic-view">
                <div class="ig-sheet">
                  <ErrorNotice />
                  <Show when={pendingMessage()}>
                    <LoadingStage />
                  </Show>
                </div>
              </div>
            </Show>
          </Show>
        }
      >
        <Switch fallback={<TableViewer showTabs={true} />}>
          <Match when={viewMode() === 'graph'}>
            <GraphView showTabs={true} />
          </Match>
          <Match when={viewMode() === 'infographic'}>
            <InfographicView />
          </Match>
        </Switch>
      </Show>
      
      <InputArea />
    </div>
  );
};

export default ViewerPanel;
