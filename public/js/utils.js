// ========================================
// Utility Functions
// ========================================

export function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

export function hashTableData(rows) {
  return JSON.stringify(rows);
}

export function filterDropStatements(sql) {
  return sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => !s.toLowerCase().startsWith("drop"))
    .join(";\n");
}

export function formatSnapshotSummary(data) {
  const tableList = data.tableNames?.length
    ? data.tableNames.join(", ")
    : "no tables";
  const hash = data.snapshotHash ? ` (${data.snapshotHash})` : "";
  return `Snapshot ${data.snapshotId}${hash} — Tables: ${tableList}`;
}

export function computeChangedTables(oldSnapshot, newSnapshot) {
  if (!oldSnapshot) return new Set(Object.keys(newSnapshot.tables));

  const changed = new Set();
  const allTables = new Set([
    ...Object.keys(oldSnapshot.tables),
    ...Object.keys(newSnapshot.tables),
  ]);

  for (const tableName of allTables) {
    const oldTable = oldSnapshot.tables[tableName];
    const newTable = newSnapshot.tables[tableName];

    if (!oldTable || !newTable) {
      changed.add(tableName);
    } else {
      const oldHash = hashTableData(oldTable.rows);
      const newHash = hashTableData(newTable.rows);
      if (oldHash !== newHash) {
        changed.add(tableName);
      }
    }
  }

  return changed;
}

export function getMessageSql(msg, snapshots) {
  if (!msg.snapshotId) return msg.content;
  const snapshot = snapshots.get(msg.snapshotId);
  return snapshot?.sql ?? msg.content;
}

export function getChartColor(index, alpha) {
  const colors = [
    `rgba(74, 222, 128, ${alpha})`,
    `rgba(96, 165, 250, ${alpha})`,
    `rgba(251, 146, 60, ${alpha})`,
    `rgba(244, 114, 182, ${alpha})`,
    `rgba(167, 139, 250, ${alpha})`,
    `rgba(250, 204, 21, ${alpha})`,
  ];
  return colors[index % colors.length];
}
