import { type Message, type Snapshot } from '../stores/appStore';

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/** What a pending answer is doing right now, as shown in the history sidebar and the query bar. */
export function pendingStep(msg: Message): string {
  if (msg.retry) return `Retrying (attempt ${msg.retry.attempt}/${msg.retry.maxRetries})`;
  if (msg.researching) return `Reading Wikipedia: ${msg.researching.join(', ')}`;
  if (msg.designing) return 'Drawing the panels';
  const drawn = msg.drawing?.at(-1);
  if (drawn) return `Drawing ${drawn.replace(/_/g, ' ')}`;
  return 'Generating';
}

export function hashTableData(rows: any[]): string {
  return JSON.stringify(rows);
}

export function filterDropStatements(sql: string): string {
  return sql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => !s.toLowerCase().startsWith('drop'))
    .join(';\n');
}

export function formatSnapshotSummary(data: any): string {
  const tableList = data.tableNames?.length
    ? data.tableNames.join(', ')
    : 'no tables';
  const hash = data.snapshotHash ? ` (${data.snapshotHash})` : '';
  return `Snapshot ${data.snapshotId}${hash} — Tables: ${tableList}`;
}

export function computeChangedTables(
  oldSnapshot: Snapshot | null,
  newSnapshot: Snapshot
): Set<string> {
  if (!oldSnapshot) return new Set(Object.keys(newSnapshot.tables));

  const changed = new Set<string>();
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

export function getMessageSql(msg: any, snapshots: Record<string, Snapshot>): string {
  if (!msg.snapshotId) return msg.content;
  const snapshot = snapshots[msg.snapshotId];
  return snapshot?.sql ?? msg.content;
}

// The infographic palette, so a table keeps its colour across views.
const TABLE_COLORS = ['#ff8661', '#5fb2ff', '#ffc93c', '#8edc5a', '#b59cff', '#3cc8d8'];

export function getChartColor(index: number, alpha: number): string {
  const colors = [
    `rgba(239, 138, 91, ${alpha})`,
    `rgba(110, 168, 220, ${alpha})`,
    `rgba(227, 190, 92, ${alpha})`,
    `rgba(147, 196, 125, ${alpha})`,
    `rgba(180, 154, 216, ${alpha})`,
    `rgba(93, 191, 178, ${alpha})`,
  ];
  return colors[index % colors.length]!;
}

export function getTableColor(tableNames: string[], tableName: string): string {
  const index = tableNames.indexOf(tableName);
  return TABLE_COLORS[index >= 0 ? index % TABLE_COLORS.length : 0]!;
}

export function isChartTable(schema: any[], rows: any[]): boolean {
  const hasChartType = schema.some((c) => c.name === '_chart_type');
  return hasChartType && rows.length > 0;
}

// Types for relationship graph
export interface GraphNode {
  id: string;           // table name
  table: string;        // table name (same as id for schema view)
  label: string;        // table name for display
  columns: Array<{ name: string; type: string; pk: boolean; fk: boolean }>;
}

export interface GraphEdge {
  id: string;           // unique edge id
  from: string;         // source table name
  to: string;           // target table name
  fromColumn: string;   // FK column name
  toColumn: string;     // referenced column name
  label: string;        // edge label (FK column name)
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

// Check if a column is a foreign key reference
export function getForeignKeyInfo(
  tableName: string,
  columnName: string,
  snapshot: Record<string, { schema: any[]; rows: any[]; foreignKeys?: { from: string; table: string; to: string }[] }>
): { table: string; column: string } | null {
  const tableData = snapshot[tableName];
  if (!tableData?.foreignKeys) return null;
  
  const fk = tableData.foreignKeys.find(fk => fk.from === columnName);
  if (!fk) return null;
  
  return { table: fk.table, column: fk.to };
}

// Build schema-level graph data from snapshot
// One node per table, one edge per foreign key relationship
export function buildGraphData(
  snapshot: Record<string, { schema: any[]; rows: any[]; foreignKeys?: { from: string; table: string; to: string }[] }>
): GraphData {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const tableSet = new Set<string>();

  // Create one node per table
  for (const [tableName, tableData] of Object.entries(snapshot)) {
    const fkColumns = new Set(tableData.foreignKeys?.map(fk => fk.from) || []);
    
    nodes.push({
      id: tableName,
      table: tableName,
      label: tableName,
      columns: tableData.schema.map((col: any) => ({
        name: col.name,
        type: col.type || 'TEXT',
        pk: col.pk >= 1,
        fk: fkColumns.has(col.name),
      })),
    });
    tableSet.add(tableName);
  }

  // Create one edge per foreign key relationship
  const edgeSet = new Set<string>();
  for (const [tableName, tableData] of Object.entries(snapshot)) {
    if (!tableData.foreignKeys?.length) continue;
    
    for (const fk of tableData.foreignKeys) {
      // Only create edge if target table exists in snapshot
      if (!tableSet.has(fk.table)) continue;
      
      const edgeId = `${tableName}.${fk.from}->${fk.table}.${fk.to}`;
      if (edgeSet.has(edgeId)) continue;
      
      edgeSet.add(edgeId);
      edges.push({
        id: edgeId,
        from: tableName,
        to: fk.table,
        fromColumn: fk.from,
        toColumn: fk.to,
        label: fk.from,
      });
    }
  }

  return { nodes, edges };
}

// Find a row in the snapshot by table and column value
export function findRowByValue(
  snapshot: Record<string, { schema: any[]; rows: any[]; foreignKeys?: any[] }>,
  tableName: string,
  columnName: string,
  value: any
): Record<string, any> | null {
  const tableData = snapshot[tableName];
  if (!tableData?.rows) return null;

  const targetValue = value == null ? '' : String(value);
  return (
    tableData.rows.find((row) => {
      const rowValue = row[columnName];
      if (rowValue == null && value == null) return true;
      return String(rowValue ?? '') === targetValue;
    }) ?? null
  );
}
