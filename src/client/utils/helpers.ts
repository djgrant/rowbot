import { type Snapshot } from '../stores/appStore';

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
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

const TABLE_COLORS = ['#4ade80', '#60a5fa', '#fb923c', '#f472b6', '#a78bfa', '#facc15'];

export function getChartColor(index: number, alpha: number): string {
  const colors = [
    `rgba(74, 222, 128, ${alpha})`,
    `rgba(96, 165, 250, ${alpha})`,
    `rgba(251, 146, 60, ${alpha})`,
    `rgba(244, 114, 182, ${alpha})`,
    `rgba(167, 139, 250, ${alpha})`,
    `rgba(250, 204, 21, ${alpha})`,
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
  id: string;
  table: string;
  label: string;
  data: Record<string, any>;
}

export interface GraphEdge {
  from: string;  // node id
  to: string;    // node id
  fromTable: string;
  toTable: string;
  fromColumn: string;
  toColumn: string;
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

// Build graph data from snapshot
export function buildGraphData(
  snapshot: Record<string, { schema: any[]; rows: any[]; foreignKeys?: { from: string; table: string; to: string }[] }>
): GraphData {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeMap = new Map<string, string>(); // "table:pkValue" -> nodeId

  // Identify join tables (all non-PK columns are foreign keys)
  const isJoinTable = (tableData: { schema: any[]; foreignKeys?: { from: string }[] }) => {
    if (!tableData.foreignKeys?.length) return false;
    const fkColumns = new Set(tableData.foreignKeys.map(fk => fk.from));
    const nonPkColumns = tableData.schema.filter((c: any) => c.pk === 0).map((c: any) => c.name);
    // It's a join table if every column is either a FK or a PK
    return nonPkColumns.every(col => fkColumns.has(col));
  };

  // First pass: create nodes for each row (deduplicated by nodeId)
  // Skip join tables - they only create edges, not nodes
  for (const [tableName, tableData] of Object.entries(snapshot)) {
    if (!tableData.rows?.length) continue;
    if (isJoinTable(tableData)) continue; // Skip join tables
    
    // Find primary key column(s) - could be composite
    const pkColumns = tableData.schema
      .filter((c: any) => c.pk >= 1)
      .sort((a: any, b: any) => a.pk - b.pk)
      .map((c: any) => c.name);
    
    // Fallback: 'id', 'name', or ALL columns (for join tables without explicit PK)
    let keyColumns: string[];
    if (pkColumns.length > 0) {
      keyColumns = pkColumns;
    } else if (tableData.schema.find((c: any) => c.name === 'id')) {
      keyColumns = ['id'];
    } else if (tableData.schema.find((c: any) => c.name === 'name')) {
      keyColumns = ['name'];
    } else {
      // No PK, no id, no name - use all columns as composite key
      keyColumns = tableData.schema.map((c: any) => c.name);
    }
    
    for (let rowIndex = 0; rowIndex < tableData.rows.length; rowIndex++) {
      const row = tableData.rows[rowIndex];
      // Build composite key from all PK columns
      const pkValue = keyColumns.map(col => row[col]).join('|');
      // Skip rows with null/undefined in any PK column
      if (keyColumns.some(col => row[col] == null)) continue;
      
      const nodeId = `${tableName}:${pkValue}`;
      
      // Skip if we already have this node (same table + pk value)
      if (nodeMap.has(nodeId)) continue;
      
      nodeMap.set(nodeId, nodeId);
      nodes.push({
        id: nodeId,
        table: tableName,
        label: String(pkValue),
        data: row,
      });
    }
  }

  // Second pass: create edges from foreign keys (deduplicated)
  const edgeSet = new Set<string>();
  for (const [tableName, tableData] of Object.entries(snapshot)) {
    if (!tableData.foreignKeys?.length || !tableData.rows?.length) continue;
    
    const joinTable = isJoinTable(tableData);
    
    if (joinTable && tableData.foreignKeys.length >= 2) {
      // For join tables, create edges between the referenced entities
      for (const row of tableData.rows) {
        // Get all FK values for this row
        const fkValues = tableData.foreignKeys.map(fk => ({
          table: fk.table,
          column: fk.to,
          value: row[fk.from],
          fromColumn: fk.from,
        })).filter(v => v.value != null);
        
        // Create edges between all pairs of referenced entities
        for (let i = 0; i < fkValues.length; i++) {
          for (let j = i + 1; j < fkValues.length; j++) {
            const from = fkValues[i];
            const to = fkValues[j];
            const fromNodeId = `${from.table}:${from.value}`;
            const toNodeId = `${to.table}:${to.value}`;
            const edgeKey = `${fromNodeId}<->${toNodeId}`;
            
            if (edgeSet.has(edgeKey)) continue;
            if (nodeMap.has(fromNodeId) && nodeMap.has(toNodeId)) {
              edgeSet.add(edgeKey);
              edges.push({
                from: fromNodeId,
                to: toNodeId,
                fromTable: from.table,
                toTable: to.table,
                fromColumn: from.fromColumn,
                toColumn: to.fromColumn,
              });
            }
          }
        }
      }
    } else {
      // Regular table - create edges from this table's rows to referenced tables
      const pkColumns = tableData.schema
        .filter((c: any) => c.pk >= 1)
        .sort((a: any, b: any) => a.pk - b.pk)
        .map((c: any) => c.name);
      let keyColumns: string[];
      if (pkColumns.length > 0) {
        keyColumns = pkColumns;
      } else if (tableData.schema.find((c: any) => c.name === 'id')) {
        keyColumns = ['id'];
      } else if (tableData.schema.find((c: any) => c.name === 'name')) {
        keyColumns = ['name'];
      } else {
        keyColumns = tableData.schema.map((c: any) => c.name);
      }
      
      for (const fk of tableData.foreignKeys) {
        for (const row of tableData.rows) {
          const fromValue = row[fk.from];
          if (fromValue == null) continue;
          
          const fromPkValue = keyColumns.map(col => row[col]).join('|');
          const fromNodeId = `${tableName}:${fromPkValue}`;
          const toNodeId = `${fk.table}:${fromValue}`;
          const edgeKey = `${fromNodeId}->${toNodeId}`;
          
          // Skip duplicate edges
          if (edgeSet.has(edgeKey)) continue;
          
          if (nodeMap.has(fromNodeId) && nodeMap.has(toNodeId)) {
            edgeSet.add(edgeKey);
            edges.push({
              from: fromNodeId,
              to: toNodeId,
              fromTable: tableName,
              toTable: fk.table,
              fromColumn: fk.from,
              toColumn: fk.to,
            });
          }
        }
      }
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
  
  return tableData.rows.find(row => row[columnName] === value) ?? null;
}
