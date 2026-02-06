import { type Component, createEffect } from "solid-js";
import {
  hasShownPanels,
  mobileChatPanelOpen,
} from "../stores/appStore";
import HistoryList from "./HistoryList";

function isChatPanelVisible(): boolean {
  return window.innerWidth >= 1200 || mobileChatPanelOpen();
}

const ChatPanel: Component = () => {
  const scrollToBottom = () => {
    if (!isChatPanelVisible()) return;
    const list = document.querySelector("#chat-panel .history-list");
    if (list instanceof HTMLElement) {
      list.scrollTo({ top: list.scrollHeight });
    }
  };

  createEffect(() => {
    if (mobileChatPanelOpen()) {
      requestAnimationFrame(scrollToBottom);
    }
  });

  return (
    <div
      id="chat-panel"
      class="panel side-panel"
      classList={{
        "hidden-initially": !hasShownPanels(),
        "mobile-open": mobileChatPanelOpen(),
      }}
    >
      <div class="mobile-panel-heading">History</div>
      <div class="panel-content">
        <HistoryList showSqlButton={false} enableUserExpand />
      </div>
    </div>
  );
};

export default ChatPanel;
