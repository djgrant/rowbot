// ========================================
// API Communication Module
// ========================================

import { state, saveToLocalStorage } from './state.js';
import { getMessageSql, formatSnapshotSummary, computeChangedTables } from './utils.js';

export function stopRequest() {
  if (state.abortController) {
    state.abortController.abort();
  }
}

export async function sendMessage(content) {
  // TODO: Implement full sendMessage logic
  console.log("sendMessage:", content);
}

export async function selectSnapshot(snapshotId, msgIndex) {
  state.currentSnapshotId = snapshotId;
  state.selectedMessageIndex = msgIndex;
  
  const response = await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: state.conversationId,
      snapshotId,
      messages: state.messages.slice(0, msgIndex + 1).map((m) => ({
        role: m.role,
        content: m.role === "assistant" ? getMessageSql(m, state.snapshots) : m.content,
      })),
    }),
  });
  
  return response.json();
}

export async function dropTables(tableNames, options = {}) {
  const { protectedTables = [] } = options;
  const keepSet = new Set(protectedTables);
  for (const pinned of state.pinnedTables) {
    keepSet.add(pinned);
  }

  const toDrop = tableNames.filter((name) => name && !keepSet.has(name));
  if (toDrop.length === 0) return;

  toDrop.forEach((name) => state.visibleTables.delete(name));

  const dropSql = toDrop
    .map((name) => `DROP TABLE IF EXISTS "${name}"`)
    .join(";\n");
    
  const snapshotId = "drop-" + Date.now();
  state.messages.push({
    role: "assistant",
    content: dropSql,
    snapshotId,
  });

  const response = await fetch("/api/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversationId: state.conversationId,
      snapshotId,
      messages: state.messages.map((m) => ({
        role: m.role,
        content: m.role === "assistant" ? getMessageSql(m, state.snapshots) : m.content,
      })),
    }),
  });

  const data = await response.json();
  const newSnapshotId = "drop-" + Date.now();
  state.snapshots.set(newSnapshotId, {
    sql: dropSql,
    tables: data.tables,
    execution: { success: true },
  });

  state.messages[state.messages.length - 1].snapshotId = newSnapshotId;
  state.currentSnapshotId = newSnapshotId;

  saveToLocalStorage();
  return data;
}

export async function dropTable(tableName) {
  return dropTables([tableName]);
}
