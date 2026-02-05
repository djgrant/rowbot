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

// Table chrome
const TABLE_BOX_BORDER = 2;  // .table-box border: 1px * 2
const TABLE_WRAPPER_GAP = 6; // .table-wrapper gap

// Chart dimensions
const CHART_MIN_WIDTH = 300;
const CHART_MAX_WIDTH = 500;
const CHART_CONTAINER_HEIGHT = 250; // .chart-container height
const CHART_HEIGHT = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + CHART_CONTAINER_HEIGHT;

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
  weight: number; // Unclamped content width for expansion weighting
}

interface TableWidthRange {
  min: number;           // Sum of column mins + chrome
  max: number;           // Sum of column maxes + chrome
  preferred: number;     // Natural width based on content
  columnRanges: ColumnWidthRange[];
  weight: number;        // Unclamped content width for expansion weighting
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
    maxChars = Math.max(maxChars, strValue.length);
  }
  const contentWidth = maxChars * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH;
  const max = Math.max(headerMin, Math.min(MAX_COL_WIDTH, Math.ceil(contentWidth)));
  
  // Min must be at least header width (never truncate headers)
  // This ensures tables don't scroll horizontally to see headers
  const min = headerMin;
  
  const weight = Math.max(headerWidth, contentWidth);
  return { min, max, weight };
}

function calculateTableWidthRange(table: TableData): TableWidthRange & { height: number; isChart: boolean } {
  // Charts have fixed dimensions
  if (table.isChart) {
    return {
      min: CHART_MIN_WIDTH,
      max: CHART_MAX_WIDTH,
      preferred: CHART_MAX_WIDTH,
      columnRanges: [], // No columns for charts
      weight: CHART_MAX_WIDTH,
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
  const weight = columnRanges.reduce((sum, r) => sum + r.weight, 0) + TABLE_BOX_BORDER;
  
  // Height: table-header + th row + td rows + wrapper gap + table-box border
  const rowCount = Math.min(table.rows.length, 12);
  const height = TABLE_HEADER_HEIGHT + TABLE_WRAPPER_GAP + TH_HEIGHT + (rowCount * TD_HEIGHT) + TABLE_BOX_BORDER;
  
  return { min, max, preferred, columnRanges, weight, height, isChart: false };
}

function isJunctionTable(schema: Array<{ name: string; type?: string }>): boolean {
  const columns = schema.map(c => c.name);
  if (columns.length < 2 || columns.length > 4) return false;
  
  const idColumns = columns.filter(c => c.toLowerCase().endsWith('_id'));
  if (idColumns.length < 2) return false;
  
  const nonIdColumns = columns.filter(c => !c.toLowerCase().endsWith('_id'));
  return nonIdColumns.length <= 1;
}

// ═══════════════════════════════════════════════════════════════════════════
// Masonry Column Selection (optimize height + density)
// ═══════════════════════════════════════════════════════════════════════════

interface TableWithDims {
  index: number;
  name: string;
  minWidth: number;        // Minimum table width
  maxWidth: number;        // Maximum table width  
  height: number;
  columnRanges: ColumnWidthRange[];
  contentWeight: number;   // Unclamped content width for expansion weighting
  isJunction: boolean;
  isChart: boolean;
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
    // We allow expansion beyond max widths to fill the row,
    // so treat this as a good fit.
    return 0;
  }
  
  return 1000;
}

function computeColumnWidthsForSet(
  columnSet: number[],
  tables: TableWithDims[],
  containerWidth: number
): number[] | null {
  if (columnSet.length === 0) return null;
  
  const gapsWidth = (columnSet.length - 1) * GAP;
  const availableForTables = containerWidth - gapsWidth;
  if (availableForTables <= 0) return null;
  
  const totalMin = columnSet.reduce((sum, i) => sum + tables[i]!.minWidth, 0);
  const totalMax = columnSet.reduce((sum, i) => sum + tables[i]!.maxWidth, 0);
  
  if (totalMin > availableForTables) {
    return null;
  }
  
  const baseWidths = columnSet.map(i => {
    const t = tables[i]!;
    if (totalMax <= availableForTables) {
      return t.maxWidth;
    } else if (totalMin >= availableForTables) {
      return t.minWidth;
    }
    const stretchFactor = (availableForTables - totalMin) / (totalMax - totalMin);
    return Math.round(t.minWidth + (t.maxWidth - t.minWidth) * stretchFactor);
  });
  
  const baseTotal = baseWidths.reduce((sum, w) => sum + w, 0);
  if (baseTotal >= availableForTables) return baseWidths;
  
  const extra = availableForTables - baseTotal;
  const weights = columnSet.map(i => Math.max(1, tables[i]!.contentWeight));
  const weightTotal = weights.reduce((sum, w) => sum + w, 0);
  
  const expanded = baseWidths.map((w, idx) => w + Math.floor((extra * weights[idx]!) / weightTotal));
  let distributed = expanded.reduce((sum, w) => sum + w, 0);
  let remaining = availableForTables - distributed;
  let cursor = 0;
  while (remaining > 0) {
    expanded[cursor] = (expanded[cursor] ?? 0) + 1;
    remaining -= 1;
    cursor = (cursor + 1) % expanded.length;
  }
  
  return expanded;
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
    // Have room for max, expand proportionally beyond max to fill
    const base = columnRanges.map(r => r.max);
    const baseTotal = base.reduce((sum, w) => sum + w, 0);
    if (baseTotal === 0) return base;
    const extra = availableForColumns - baseTotal;
    if (extra <= 0) return base;
    
    const weights = base.map((_, idx) => Math.max(1, columnRanges[idx]!.weight));
    const weightTotal = weights.reduce((sum, w) => sum + w, 0);
    const expanded = base.map((w, idx) => w + Math.floor((extra * weights[idx]!) / weightTotal));
    let distributed = expanded.reduce((sum, w) => sum + w, 0);
    let remaining = availableForColumns - distributed;
    let cursor = 0;
    while (remaining > 0) {
      expanded[cursor] = (expanded[cursor] ?? 0) + 1;
      remaining -= 1;
      cursor = (cursor + 1) % expanded.length;
    }
    
    return expanded;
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
 */
function assignPositionsMasonry(
  tables: TableWithDims[],
  columnWidths: number[],
  tableOrder: number[]
): TableLayout[] {
  if (columnWidths.length === 0 || tableOrder.length === 0) return [];
  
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
  
  const centerIndex = (columnWidths.length - 1) / 2;
  const widthBias = 0.1;
  const centerBias = 8;
  
  for (const tableIndex of tableOrder) {
    const t = tables[tableIndex]!;
    
    // Find the best column for this table (shortest column that can fit the table width)
    let bestCol = -1;
    let bestScore = Infinity;
    let bestY = 0;
    
    for (let col = 0; col < columnWidths.length; col++) {
      const colWidth = columnWidths[col]!;
      const colY = columnBottoms[col]!;
      
      if (t.minWidth <= colWidth) {
        let score = colY - colWidth * widthBias;
        if (t.isJunction) {
          score += Math.abs(col - centerIndex) * centerBias;
        }
        if (score < bestScore) {
          bestCol = col;
          bestScore = score;
          bestY = colY;
        }
      }
    }
    
    // If no column fits, this layout is invalid
    if (bestCol === -1) {
      return [];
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
  
  return layouts;
}

function sortColumnsForPlacement(columnWidths: number[]): number[] {
  return columnWidths
    .map((width, index) => ({ width, index }))
    .sort((a, b) => {
      if (b.width !== a.width) return b.width - a.width;
      return a.index - b.index;
    })
    .map(c => c.width);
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
      contentWeight: range.weight,
      isJunction: !range.isChart && isJunctionTable(t.schema),
      isChart: range.isChart,
    };
  });
  
  // Step 2: Choose column set that minimizes height, then badness, then prefers more columns
  const n = tablesWithDims.length;
  const maxMask = 1 << n;
  const tableOrder = [...tablesWithDims]
    .map(t => t.index)
    .sort((a, b) => {
      const ta = tablesWithDims[a]!;
      const tb = tablesWithDims[b]!;
      const weightDiff = tb.contentWeight - ta.contentWeight;
      const weightTol = Math.max(tb.contentWeight, ta.contentWeight) * 0.05;
      if (Math.abs(weightDiff) > weightTol) return weightDiff;
      if (tb.height !== ta.height) return tb.height - ta.height;
      if (tb.minWidth !== ta.minWidth) return tb.minWidth - ta.minWidth;
      return ta.index - tb.index;
    });
  
  let bestLayouts: TableLayout[] = [];
  let bestHeight = Infinity;
  let bestBadness = Infinity;
  let bestTruncation = Infinity;
  let bestColumns = 0;
  
  const columnSets: number[][] = [];

  if (n <= 10) {
    for (let mask = 1; mask < maxMask; mask++) {
      const columnSet: number[] = [];
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) columnSet.push(i);
      }
      columnSets.push(columnSet);
    }
  } else {
    // Greedy column candidates: scales to unlimited tables without exponential search.
    const indices = tablesWithDims.map(t => t.index);
    indices.sort((a, b) => {
      const ta = tablesWithDims[a]!;
      const tb = tablesWithDims[b]!;
      if (ta.minWidth !== tb.minWidth) return ta.minWidth - tb.minWidth;
      return ta.index - tb.index;
    });

    const maxSet: number[] = [];
    let usedWidth = 0;
    for (const idx of indices) {
      const t = tablesWithDims[idx]!;
      const nextWidth = usedWidth === 0 ? t.minWidth : usedWidth + GAP + t.minWidth;
      if (nextWidth <= containerWidth) {
        maxSet.push(idx);
        usedWidth = nextWidth;
      } else {
        break;
      }
    }

    if (maxSet.length === 0) {
      maxSet.push(indices[0]!);
    }

    for (let k = 1; k <= maxSet.length; k++) {
      columnSets.push(maxSet.slice(0, k));
    }
  }

  for (const columnSet of columnSets) {
    const columnWidthsRaw = computeColumnWidthsForSet(columnSet, tablesWithDims, containerWidth);
    const columnWidths = columnWidthsRaw ? sortColumnsForPlacement(columnWidthsRaw) : null;
    if (!columnWidths) continue;
    
    const maxColWidth = Math.max(...columnWidths);
    const anyTooWide = tablesWithDims.some(t => t.minWidth > maxColWidth);
    if (anyTooWide) continue;
    
    const layouts = assignPositionsMasonry(tablesWithDims, columnWidths, tableOrder);
    if (layouts.length === 0) continue;
    
    const height = Math.max(...layouts.map(l => l.y + l.height));
    const badness = calculateRowBadness(columnSet, tablesWithDims, containerWidth, true);
    const truncation = tablesWithDims.reduce((sum, t) => {
      const ideal = t.contentWeight;
      if (ideal <= maxColWidth) return sum;
      return sum + (ideal - maxColWidth) / ideal;
    }, 0);
    
    const isBetter =
      height < bestHeight ||
      (height === bestHeight && truncation < bestTruncation) ||
      (height === bestHeight && truncation === bestTruncation && badness < bestBadness) ||
      (height === bestHeight && truncation === bestTruncation && badness === bestBadness && columnSet.length > bestColumns);
    
    if (isBetter) {
      bestLayouts = layouts;
      bestHeight = height;
      bestBadness = badness;
      bestTruncation = truncation;
      bestColumns = columnSet.length;
    }
  }
  
  if (bestLayouts.length === 0) {
    // Heuristic fallback: maximize columns using minimum widths
    const indices = tablesWithDims.map(t => t.index);
    indices.sort((a, b) => {
      const ta = tablesWithDims[a]!;
      const tb = tablesWithDims[b]!;
      if (ta.minWidth !== tb.minWidth) return ta.minWidth - tb.minWidth;
      return ta.index - tb.index;
    });
    
    const columnSet: number[] = [];
    let usedWidth = 0;
    for (const idx of indices) {
      const t = tablesWithDims[idx]!;
      const nextWidth = usedWidth === 0 ? t.minWidth : usedWidth + GAP + t.minWidth;
      if (nextWidth <= containerWidth) {
        columnSet.push(idx);
        usedWidth = nextWidth;
      }
    }
    
    if (columnSet.length === 0) {
      columnSet.push(indices[0]!);
    }
    
    let columnWidths = computeColumnWidthsForSet(columnSet, tablesWithDims, containerWidth) ?? [containerWidth];
    columnWidths = sortColumnsForPlacement(columnWidths);
    bestLayouts = assignPositionsMasonry(tablesWithDims, columnWidths, tableOrder);
    if (bestLayouts.length === 0) {
      columnWidths = [containerWidth];
      columnWidths = sortColumnsForPlacement(columnWidths);
      bestLayouts = assignPositionsMasonry(tablesWithDims, columnWidths, tableOrder);
    }
    bestHeight = bestLayouts.length > 0
      ? Math.max(...bestLayouts.map(l => l.y + l.height))
      : 0;
  }
  
  return { tables: bestLayouts, totalHeight: bestHeight === Infinity ? 0 : bestHeight };
}
