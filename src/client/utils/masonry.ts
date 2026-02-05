/**
 * Optimal Masonry Layout Engine
 * 
 * Full top-down control of table layout:
 * 1. Calculate column widths from content (chars → pixels)
 * 2. Calculate table dimensions (width + height)
 * 3. Optimal bin-packing to minimize height while maximizing horizontal density
 * 4. Return positions AND dimensions for each table
 */

// ═══════════════════════════════════════════════════════════════════════════
// CSS-derived constants (must match styles.css)
// ═══════════════════════════════════════════════════════════════════════════

// Column constraints
const MIN_COL_WIDTH = 52;    // .data-table th/td min-width
const MAX_COL_WIDTH = 400;   // .data-table td max-width

// Typography
const CHAR_WIDTH = 7.2;      // Monospace char width at 13px font-size
const CELL_H_PADDING = 30;   // th/td padding: 15px * 2
const SORT_ICON_WIDTH = 16;  // .sort-icon margin-left + icon width

// Heights
const TH_HEIGHT = 41;        // th: padding 10px*2 + font 12px + border 1px + line-height
const TD_HEIGHT = 41;        // td: padding 10px*2 + content ~20px + border 1px
const TABLE_HEADER_HEIGHT = 28; // .table-header: button height + padding

// Chart dimensions
const CHART_MIN_WIDTH = 300;
const CHART_MAX_WIDTH = 500;
const CHART_HEIGHT = 250;    // .chart-container height + header

// Table chrome
const TABLE_BOX_BORDER = 2;  // .table-box border: 1px * 2
const TABLE_WRAPPER_GAP = 6; // .table-wrapper gap

// Layout
const GAP = 16;              // Gap between tables

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface TableData {
  name: string;
  schema: Array<{ name: string; type?: string }>;
  rows: Array<Record<string, any>>;
  isChart?: boolean;  // If true, uses fixed chart dimensions
}

export interface TableLayout {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  columnWidths: number[];
  isChart?: boolean;
}

export interface LayoutResult {
  tables: TableLayout[];
  totalHeight: number;
}

// ═══════════════════════════════════════════════════════════════════════════
// Width Calculation (with ranges for flexible layout)
// ═══════════════════════════════════════════════════════════════════════════

interface ColumnWidthRange {
  min: number;  // Minimum usable width (header + sort icon)
  max: number;  // Maximum useful width (fits all content)
}

interface TableWidthRange {
  min: number;           // Sum of column mins + chrome
  max: number;           // Sum of column maxes + chrome
  preferred: number;     // Natural width based on content
  columnRanges: ColumnWidthRange[];
}

function calculateColumnWidthRange(
  columnName: string,
  rows: Array<Record<string, any>>
): ColumnWidthRange {
  // Minimum: header text + sort icon (columns can't shrink below header)
  // Headers must always be fully visible without truncation
  const headerWidth = columnName.length * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH;
  const headerMin = Math.max(MIN_COL_WIDTH, Math.ceil(headerWidth));
  
  // Maximum: widest content in column
  let maxChars = columnName.length;
  for (const row of rows) {
    const value = row[columnName];
    const strValue = value == null ? '' : String(value);
    maxChars = Math.max(maxChars, Math.min(strValue.length, 50));
  }
  const contentWidth = maxChars * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH;
  const max = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.ceil(contentWidth)));
  
  // Min must be at least header width (never truncate headers)
  // This ensures tables don't scroll horizontally to see headers
  const min = Math.max(headerMin, Math.min(max, headerMin));
  
  return { min, max };
}

function calculateTableWidthRange(table: TableData): TableWidthRange & { height: number; isChart: boolean } {
  // Charts have fixed dimensions
  if (table.isChart) {
    return {
      min: CHART_MIN_WIDTH,
      max: CHART_MAX_WIDTH,
      preferred: CHART_MAX_WIDTH,
      columnRanges: [], // No columns for charts
      height: CHART_HEIGHT,
      isChart: true,
    };
  }
  
  const columnRanges = table.schema.map(col => 
    calculateColumnWidthRange(col.name, table.rows)
  );
  
  const min = columnRanges.reduce((sum, r) => sum + r.min, 0) + TABLE_BOX_BORDER;
  const max = columnRanges.reduce((sum, r) => sum + r.max, 0) + TABLE_BOX_BORDER;
  const preferred = max; // Natural width is max (show all content)
  
  // Height: table-header + th row + td rows + wrapper gap + table-box border
  const rowCount = Math.min(table.rows.length, 12);
  const height = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + TH_HEIGHT + (rowCount * TD_HEIGHT) + TABLE_BOX_BORDER;
  
  return { min, max, preferred, columnRanges, height, isChart: false };
}

// Legacy function for backward compatibility
function calculateColumnWidth(
  columnName: string,
  rows: Array<Record<string, any>>
): number {
  const range = calculateColumnWidthRange(columnName, rows);
  return range.max;
}

function calculateTableDimensions(table: TableData): {
  width: number;
  height: number;
  columnWidths: number[];
} {
  const range = calculateTableWidthRange(table);
  const columnWidths = range.columnRanges.map(r => r.max);
  return { width: range.max, height: range.height, columnWidths };
}

// ═══════════════════════════════════════════════════════════════════════════
// Bin Packing Algorithm (with flexible widths)
// ═══════════════════════════════════════════════════════════════════════════

interface TableWithDims {
  index: number;
  name: string;
  minWidth: number;        // Minimum table width
  maxWidth: number;        // Maximum table width  
  height: number;
  columnRanges: ColumnWidthRange[];
  isChart: boolean;
}

/**
 * Generate all valid row combinations using MINIMUM widths.
 * This maximizes the number of tables that can fit on each row.
 */
function generateValidRows(
  tables: TableWithDims[],
  containerWidth: number
): number[][] {
  const n = tables.length;
  if (n === 0) return [];
  
  const validRows: number[][] = [];
  const maxMask = 1 << n;
  
  for (let mask = 1; mask < maxMask; mask++) {
    const indices: number[] = [];
    let totalMinWidth = 0;
    
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        indices.push(i);
        totalMinWidth += tables[i]!.minWidth;
      }
    }
    
    const totalWithGaps = totalMinWidth + (indices.length - 1) * GAP;
    
    if (totalWithGaps <= containerWidth) {
      validRows.push(indices);
    }
  }
  
  return validRows;
}

/**
 * Calculate row fill ratio (0 to 1).
 * 1.0 = row can perfectly fill container width.
 */
function calculateFillRatio(
  rowIndices: number[],
  tables: TableWithDims[],
  containerWidth: number
): number {
  if (rowIndices.length === 0) return 0;
  
  const gapsWidth = (rowIndices.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  
  const totalMax = rowIndices.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  return Math.min(1, totalMax / availableForTables);
}

/**
 * Calculate a "badness" score for a row assignment.
 * Lower is better. Inspired by Knuth-Plass line-breaking.
 * 
 * Prefers:
 * - Rows that fill close to 100% (using max widths)
 * - Final rows can have a single small table
 */
function calculateRowBadness(
  rowIndices: number[],
  tables: TableWithDims[],
  containerWidth: number,
  isFinalRow: boolean
): number {
  if (rowIndices.length === 0) return Infinity;
  
  const gapsWidth = (rowIndices.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  
  const totalMin = rowIndices.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
  const totalMax = rowIndices.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  // Perfect: tables can expand to exactly fill the row
  if (totalMax >= availableForTables && totalMin <= availableForTables) {
    const compressionRatio = (availableForTables - totalMin) / (totalMax - totalMin || 1);
    return (1 - compressionRatio) * 10;
  }
  
  // Row doesn't fill 100% (tables at max width still have space)
  if (totalMax < availableForTables) {
    const fillRatio = totalMax / availableForTables;
    const wastedRatio = 1 - fillRatio;
    
    // Final row exception: single small table (<50%) is OK
    if (isFinalRow && rowIndices.length === 1 && fillRatio < 0.5) {
      return 5;
    }
    
    // Penalize unfilled space, but not as harshly as before
    // This allows packing when it's the best option
    return wastedRatio * 100;
  }
  
  return 1000;
}

/**
 * Find optimal assignment of tables to rows using dynamic programming.
 * Optimizes for: minimum total height, with badness as tiebreaker.
 * 
 * Prefers rows that fill to 100% when possible, but allows packing
 * when tables are too small to fill.
 */
function findOptimalAssignment(
  tables: TableWithDims[],
  containerWidth: number
): number[][] {
  const n = tables.length;
  if (n === 0) return [];
  
  const validRows = generateValidRows(tables, containerWidth);
  if (validRows.length === 0) {
    return tables.map((_, i) => [i]);
  }
  
  // DP: dp[mask] = { height, badness, assignment }
  const dp = new Map<number, { height: number; badness: number; rows: number[][] }>();
  dp.set(0, { height: 0, badness: 0, rows: [] });
  
  const fullMask = (1 << n) - 1;
  
  for (let mask = 0; mask <= fullMask; mask++) {
    const current = dp.get(mask);
    if (!current) continue;
    
    for (const row of validRows) {
      const rowMask = row.reduce((m, i) => m | (1 << i), 0);
      if (mask & rowMask) continue;
      
      const newMask = mask | rowMask;
      const isFinalRow = newMask === fullMask;
      
      const rowHeight = Math.max(...row.map(i => tables[i]!.height));
      const newHeight = current.height + rowHeight + (current.rows.length > 0 ? GAP : 0);
      const badness = calculateRowBadness(row, tables, containerWidth, isFinalRow);
      const newBadness = current.badness + badness;
      
      const existing = dp.get(newMask);
      const isBetter = !existing || 
        newHeight < existing.height ||
        (newHeight === existing.height && newBadness < existing.badness);
      
      if (isBetter) {
        dp.set(newMask, {
          height: newHeight,
          badness: newBadness,
          rows: [...current.rows, row],
        });
      }
    }
  }
  
  const result = dp.get(fullMask);
  if (!result) {
    return tables.map((_, i) => [i]);
  }
  
  return result.rows;
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (with flexible width distribution)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Distribute available width among columns proportionally.
 * Each column gets expanded from its min toward its max based on available space.
 */
function distributeColumnWidths(
  columnRanges: ColumnWidthRange[],
  targetTableWidth: number
): number[] {
  const tableChrome = TABLE_BOX_BORDER;
  const availableForColumns = targetTableWidth - tableChrome;
  
  const totalMin = columnRanges.reduce((sum, r) => sum + r.min, 0);
  const totalMax = columnRanges.reduce((sum, r) => sum + r.max, 0);
  
  if (availableForColumns <= totalMin) {
    // Can't shrink below min, use mins
    return columnRanges.map(r => r.min);
  }
  
  if (availableForColumns >= totalMax) {
    // Have room for max, use maxes
    return columnRanges.map(r => r.max);
  }
  
  // Distribute proportionally between min and max
  const totalStretch = totalMax - totalMin;
  const stretchFactor = (availableForColumns - totalMin) / totalStretch;
  
  return columnRanges.map(r => {
    const stretch = (r.max - r.min) * stretchFactor;
    return Math.round(r.min + stretch);
  });
}

/**
 * Column-based masonry layout.
 * Places tables in columns, utilizing vertical space when tables have different heights.
 * 
 * Algorithm:
 * 1. Determine column structure from first row
 * 2. Place subsequent tables in the column with the shortest height
 * 3. Tables expand to fill their column width
 */
function assignPositionsMasonry(
  rows: number[][],
  tables: TableWithDims[],
  containerWidth: number
): TableLayout[] {
  if (rows.length === 0) return [];
  
  // First, calculate widths for the first row (defines column structure)
  const firstRow = rows[0]!;
  const gapsWidth = (firstRow.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  
  const totalMin = firstRow.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
  const totalMax = firstRow.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  // Calculate column widths from first row
  const columnWidths: number[] = firstRow.map(i => {
    const t = tables[i]!;
    if (totalMax <= availableForTables) {
      return t.maxWidth;
    } else if (totalMin >= availableForTables) {
      return t.minWidth;
    } else {
      const stretchFactor = (availableForTables - totalMin) / (totalMax - totalMin);
      return Math.round(t.minWidth + (t.maxWidth - t.minWidth) * stretchFactor);
    }
  });
  
  // Calculate column X positions
  const columnXs: number[] = [];
  let x = 0;
  for (const w of columnWidths) {
    columnXs.push(x);
    x += w + GAP;
  }
  
  // Track the bottom Y of each column
  const columnBottoms: number[] = new Array(columnWidths.length).fill(0);
  
  const layouts: TableLayout[] = [];
  
  // Place all tables
  for (const row of rows) {
    for (const tableIndex of row) {
      const t = tables[tableIndex]!;
      
      // Find the best column for this table (shortest column that can fit the table width)
      let bestCol = 0;
      let bestY = columnBottoms[0]!;
      
      for (let col = 0; col < columnWidths.length; col++) {
        const colWidth = columnWidths[col]!;
        const colY = columnBottoms[col]!;
        
        // Check if table can fit in this column (within reasonable range)
        if (t.minWidth <= colWidth && colY < bestY) {
          bestCol = col;
          bestY = colY;
        }
      }
      
      // If no column fits well, find the one with least height
      if (bestY === columnBottoms[0]) {
        for (let col = 0; col < columnWidths.length; col++) {
          if (columnBottoms[col]! < bestY) {
            bestCol = col;
            bestY = columnBottoms[col]!;
          }
        }
      }
      
      const allocatedWidth = columnWidths[bestCol]!;
      const colWidths = t.isChart ? [] : distributeColumnWidths(t.columnRanges, allocatedWidth);
      
      layouts.push({
        name: t.name,
        x: columnXs[bestCol]!,
        y: bestY > 0 ? bestY + GAP : 0,
        width: allocatedWidth,
        height: t.height,
        columnWidths: colWidths,
        isChart: t.isChart,
      });
      
      // Update column bottom
      columnBottoms[bestCol] = (bestY > 0 ? bestY + GAP : 0) + t.height;
    }
  }
  
  return layouts;
}

/**
 * Convert row assignments to absolute positions (legacy row-based).
 * Expands tables to fill available row width.
 */
function assignPositionsRowBased(
  rows: number[][],
  tables: TableWithDims[],
  containerWidth: number
): TableLayout[] {
  const layouts: TableLayout[] = [];
  let y = 0;
  
  for (const row of rows) {
    const rowHeight = Math.max(...row.map(i => tables[i]!.height));
    const gapsWidth = (row.length - 1) * GAP;
    const availableForTables = containerWidth - gapsWidth;
    
    // Calculate how to distribute width among tables in this row
    const totalMin = row.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
    const totalMax = row.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
    
    // Calculate each table's allocated width
    const tableWidths: number[] = row.map(i => {
      const t = tables[i]!;
      if (totalMax <= availableForTables) {
        // Room for everyone at max
        return t.maxWidth;
      } else if (totalMin >= availableForTables) {
        // Must use mins
        return t.minWidth;
      } else {
        // Proportional distribution
        const stretchFactor = (availableForTables - totalMin) / (totalMax - totalMin);
        return Math.round(t.minWidth + (t.maxWidth - t.minWidth) * stretchFactor);
      }
    });
    
    let x = 0;
    for (let idx = 0; idx < row.length; idx++) {
      const tableIndex = row[idx]!;
      const t = tables[tableIndex]!;
      const allocatedWidth = tableWidths[idx]!;
      const columnWidths = t.isChart ? [] : distributeColumnWidths(t.columnRanges, allocatedWidth);
      
      layouts.push({
        name: t.name,
        x,
        y,
        width: allocatedWidth,
        height: t.height,
        columnWidths,
        isChart: t.isChart,
      });
      x += allocatedWidth + GAP;
    }
    
    y += rowHeight + GAP;
  }
  
  return layouts;
}

/**
 * Main entry point: compute optimal layout for tables
 */
export function computeLayout(
  tables: TableData[],
  containerWidth: number
): LayoutResult {
  if (tables.length === 0 || containerWidth <= 0) {
    return { tables: [], totalHeight: 0 };
  }
  
  // Step 1: Calculate width ranges for all tables
  const tablesWithDims: TableWithDims[] = tables.map((t, index) => {
    const range = calculateTableWidthRange(t);
    return {
      index,
      name: t.name,
      minWidth: Math.min(range.min, containerWidth),
      maxWidth: Math.min(range.max, containerWidth),
      height: range.height,
      columnRanges: range.columnRanges,
      isChart: range.isChart,
    };
  });
  
  // Step 2: Find optimal row assignment (uses min widths for packing)
  const rows = findOptimalAssignment(tablesWithDims, containerWidth);
  
  // Step 3: Compute positions using true masonry layout (utilizes vertical space)
  const layouts = assignPositionsMasonry(rows, tablesWithDims, containerWidth);
  
  // Step 4: Calculate total height
  const totalHeight = layouts.length > 0
    ? Math.max(...layouts.map(l => l.y + l.height))
    : 0;
  
  return { tables: layouts, totalHeight };
}
