import {
  conversationId,
  setMessages,
  setSnapshots,
  setCurrentSnapshotId,
  setPreviousSnapshotId,
  showSidePanels,
  showHistoryPanel,
  setMobileChatPanelOpen,
  setVisibleTables,
  visibleTables,
  setPinnedTables,
  messages,
  snapshots,
  currentSnapshotId,
  pinnedTables,
  turnstileToken,
  setTurnstileToken,
  selectedMessageIndex,
  setSelectedMessageIndex,
  type Message,
  type Snapshot,
} from "../stores/appStore";
import {
  getMessageSql,
  formatSnapshotSummary,
  computeChangedTables,
} from "./helpers";

export async function selectSnapshot(snapshotId: string, msgIndex: number) {
  setCurrentSnapshotId(snapshotId);
  setSelectedMessageIndex(msgIndex);

  // Check if this is the latest
  let latestIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg && msg.role === "assistant" && msg.snapshotId) {
      latestIndex = i;
      break;
    }
  }
  if (msgIndex === latestIndex) {
    setSelectedMessageIndex(-1);
  }

  // Restore backend DB to this snapshot
  await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: conversationId(),
      snapshotId,
      messages: messages.slice(0, msgIndex + 1).map((m) => ({
        role: m.role,
        content:
          m.role === "assistant" ? getMessageSql(m, snapshots) : m.content,
      })),
    }),
  });

  const snapshot = snapshots[snapshotId];
  if (snapshot) {
    setVisibleTables(new Set(Object.keys(snapshot.tables)));
  }
}

export async function dropTables(
  tableNames: string[],
  options: { protectedTables?: string[] } = {},
) {
  const { protectedTables = [] } = options;
  const keepSet = new Set(protectedTables);
  for (const pinned of pinnedTables()) {
    keepSet.add(pinned);
  }

  const uniqueNames = [...new Set(tableNames)];
  const toDrop = uniqueNames.filter((name) => name && !keepSet.has(name));
  if (toDrop.length === 0) return;

  setVisibleTables((prev) => {
    const next = new Set(prev);
    toDrop.forEach((name) => next.delete(name));
    return next;
  });

  const dropSql = toDrop
    .map((name) => `DROP TABLE IF EXISTS "${name}"`)
    .join(";\n");
  const snapshotId = "drop-" + Date.now();

  setMessages(messages.length, {
    role: "assistant",
    content: dropSql,
    snapshotId,
  });

  const res = await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: conversationId(),
      snapshotId: "drop-" + Date.now(),
      messages: messages.map((m) => ({
        role: m.role,
        content:
          m.role === "assistant" ? getMessageSql(m, snapshots) : m.content,
      })),
    }),
  });

  const data = (await res.json()) as { tables: Record<string, any> };
  const newSnapshotId = "drop-" + Date.now();

  setSnapshots(newSnapshotId, {
    sql: dropSql,
    tables: data.tables,
    execution: { success: true },
    links: snapshots[currentSnapshotId()!]?.links,
  });

  setMessages(messages.length - 1, "snapshotId", newSnapshotId);
  setCurrentSnapshotId(newSnapshotId);
}

export async function dropTable(tableName: string) {
  return dropTables([tableName]);
}

export async function sendMessage(
  content: string,
  onUpdate?: (msg: Message) => void,
): Promise<void> {
  if (
    selectedMessageIndex() !== -1 &&
    selectedMessageIndex() < messages.length - 1
  ) {
    setMessages(messages.slice(0, selectedMessageIndex() + 1));
  }
  setSelectedMessageIndex(-1);

  const userMsgIndex = messages.length;
  setMessages(userMsgIndex, { role: "user", content });

  // Add placeholder message
  const placeholderIndex = userMsgIndex + 1;
  setMessages(placeholderIndex, {
    role: "assistant",
    content: "",
    snapshotId: "pending-" + Date.now(),
    pending: true,
  });
  showHistoryPanel();

  const startSnapshotId = currentSnapshotId();
  const previousSnapshot = snapshots[startSnapshotId!] ?? null;
  const previouslyVisible = new Set(visibleTables());

  // Tables already on screen stay visible, joined by whatever this answer changed.
  const nextVisibleTables = (snapshot: Snapshot) => {
    const tables = snapshot.tables;
    const visible = new Set(
      [
        ...previouslyVisible,
        ...computeChangedTables(previousSnapshot, snapshot),
        ...pinnedTables(),
      ].filter((t) => t in tables),
    );
    return visible.size > 0 ? visible : new Set(Object.keys(tables));
  };
  const progressId = "progress-" + Date.now();
  let shownProgress = false;

  // Render tables as the server executes each statement.
  // Cells keep links from earlier turns, e.g. after a follow-up that didn't need Wikipedia.
  const withEarlierLinks = (links?: Snapshot["links"]) => ({ ...previousSnapshot?.links, ...links });

  const showProgress = (tables: Snapshot["tables"], links?: Snapshot["links"]) => {
    const progress: Snapshot = { sql: "", tables, execution: { success: true }, links: withEarlierLinks(links) };
    setSnapshots(progressId, progress);
    setCurrentSnapshotId(progressId);
    setVisibleTables(nextVisibleTables(progress));
    if (!shownProgress) {
      shownProgress = true;
      showSidePanels();
    }
  };

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversationId: conversationId(),
        pinnedTables: [...pinnedTables()],
        turnstileToken: turnstileToken(),
        messages: messages.flatMap((m, i) => {
          if (m.role !== "user") return [];
          const sources = messages[i + 1]?.sources?.map((s) => s.title);
          return [{ role: m.role, content: m.content, ...(sources?.length ? { sources } : {}) }];
        }),
      }),
    });

    if (!res.ok) {
      throw new Error(`Server error: ${res.status} ${res.statusText}`);
    }

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let data: any = null;
    let eventType: string | null = null;
    let receivedFinal = false;
    let lineCount = 0;
    // keep SSE parsing simple in production; logs removed

    while (true) {
      const { done, value } = await reader.read();
      // ignore chunk logging
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        lineCount += 1;

        if (trimmed.startsWith("event:")) {
          eventType = trimmed.slice(6).trim();
          // ignore event logging
          continue;
        }

        if (trimmed.startsWith("data:")) {
          const payload = trimmed.slice(5).trim();
          let eventData: any = null;
          try {
            eventData = JSON.parse(payload);
          } catch (err) {
            throw err;
          }

          if (eventType === "status") {
            setMessages(placeholderIndex, "researching", eventData.status === "researching" ? eventData.terms : undefined);
            if (eventData.status === "designing") setMessages(placeholderIndex, "designing", true);
          } else if (eventType === "progress") {
            setMessages(placeholderIndex, "drawing", Object.keys(eventData.tables));
            showProgress(eventData.tables, eventData.links);
          } else if (eventType === "retry" || eventData.attempt !== undefined) {
            // Retry event - replace placeholder with updated retry info
            setMessages(placeholderIndex, {
              role: "assistant",
              content: "",
              snapshotId: "retry-" + Date.now(),
              pending: true,
              retry: {
                attempt: eventData.attempt,
                maxRetries: eventData.maxRetries,
                error: eventData.error,
              },
            });
          } else if (eventType === "result" || eventData.snapshotId) {
            // Final result
            data = eventData;
            receivedFinal = true;
            break;
          } else if (eventType === "error" || eventData.error) {
            throw new Error(eventData.error);
          }

          // Reset event type after handling data
          eventType = null;
        }
      }

      if (receivedFinal) {
        await reader.cancel();
        break;
      }
    }

    if (!data) {
      throw new Error("No result received from server");
    }

    setSnapshots(data.snapshotId, {
      sql: data.sql,
      tables: data.tables,
      execution: data.execution,
      links: withEarlierLinks(data.links),
    });
    // Replace placeholder with final message
    setMessages(placeholderIndex, {
      role: "assistant",
      content: formatSnapshotSummary(data),
      pending: false,
      retry: undefined,
      snapshotId: data.snapshotId,
      error: data.execution?.error,
      sources: data.sources?.length ? data.sources : undefined,
    });
    showSidePanels();
    setPreviousSnapshotId(startSnapshotId);
    setCurrentSnapshotId(data.snapshotId);
    setSnapshots(progressId, undefined!);

    setVisibleTables(
      nextVisibleTables({
        sql: data.sql,
        tables: data.tables,
        execution: data.execution,
      }),
    );

    // Reset Turnstile for next request
    try {
      const widget = document.getElementById("turnstile-widget");
      if (widget && (window as any).turnstile?.reset) {
        setTurnstileToken(null);
        (window as any).turnstile.reset("#turnstile-widget");
      }
    } catch (err) {
      // ignore turnstile reset errors
    }
  } catch (err: any) {
    if (shownProgress) {
      setCurrentSnapshotId(startSnapshotId);
      setSnapshots(progressId, undefined!);
    }
    const errorMsg = err.message.includes("timeout")
      ? "Request timed out"
      : err.message.includes("fetch")
        ? "Network error - check connection"
        : err.message;
    // ignore logging

    setMessages(placeholderIndex, {
      role: "assistant",
      content: "",
      pending: false,
      retry: undefined,
      snapshotId: "error-" + Date.now(),
      error: errorMsg,
    });
    showSidePanels();
    setMobileChatPanelOpen(true);
  }
}
