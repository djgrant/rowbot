// ═══════════════════════════════════════════════════════════════════════════
// CSS-derived constants (must match styles.css)
// ═══════════════════════════════════════════════════════════════════════════

// Column constraints
const MIN_COL_WIDTH = 52; // .data-table th/td min-width
const MAX_COL_WIDTH = 400; // .data-table td max-width

// Typography
const CHAR_WIDTH = 7.2; // Monospace char width at 13px font-size
const CELL_H_PADDING = 30; // th/td padding: 15px * 2
const SORT_ICON_WIDTH = 16; // .sort-icon margin-left + icon width
const CHIP_EXTRA = 34; // .ref-chip padding, border, gap and link icon, beyond its text

// Heights
const TH_HEIGHT = 41; // th: padding 10px*2 + font 12px + border 1px + line-height
const TD_HEIGHT = 41; // td: padding 10px*2 + content ~20px + border 1px
const TABLE_HEADER_HEIGHT = 28; // .table-header: button height + padding
const TABLE_HEADER_MARGIN_TOP = 6; // .table-header margin-top

// Table chrome
const TABLE_BOX_BORDER = 2; // .table-box border: 1px * 2
const TABLE_WRAPPER_GAP = 6; // .table-wrapper gap
const TABLE_CHROME_HEIGHT =
  TABLE_HEADER_MARGIN_TOP +
  TABLE_HEADER_HEIGHT +
  TABLE_WRAPPER_GAP +
  TH_HEIGHT +
  TABLE_BOX_BORDER;
const TABLE_FILLER_ROW_RATIO = 1; // Allow filler rows up to 100% of current row count

// Chart dimensions (responsive)
const CHART_MIN_WIDTH = 320;
const CHART_MAX_WIDTH = 1100;
const CHART_MIN_CONTAINER_HEIGHT = 240;
const CHART_MAX_CONTAINER_HEIGHT = 620;
const CHART_ASPECT_RATIO = 9 / 16; // height = width * ratio
const CHART_BASE_HEIGHT =
  TABLE_HEADER_MARGIN_TOP +
  TABLE_HEADER_HEIGHT +
  TABLE_WRAPPER_GAP +
  CHART_MIN_CONTAINER_HEIGHT;

// Layout
const H_GAP = 38; // Horizontal grid-aligned gutter
const V_GAP = 41; // Slightly lower vertical gutter (header margin already adds vertical rhythm)
const RESERVE_GAP = 38; // Safety gutter reserved in skyline updates

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface TableData {
  name: string;
  schema: Array<{ name: string; type?: string }>;
  rows: Array<Record<string, any>>;
  isChart?: boolean; // If true, uses fixed chart dimensions
  chipColumns?: string[]; // Foreign keys, drawn as chips that need room around their text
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

function totalHeightOf(layouts: TableLayout[]): number {
  return layouts.length === 0 ? 0 : Math.max(...layouts.map((t) => t.y + t.height));
}

function compactVertical(layouts: TableLayout[]): TableLayout[] {
  if (layouts.length <= 1) return layouts.map((layout) => ({ ...layout }));

  const sorted = layouts
    .map((layout) => ({ ...layout }))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x));
  const placed: TableLayout[] = [];

  for (const item of sorted) {
    let minY = 0;
    for (const prev of placed) {
      const overlapX = item.x < prev.x + prev.width && item.x + item.width > prev.x;
      if (!overlapX) continue;
      minY = Math.max(minY, prev.y + prev.height + V_GAP);
    }
    item.y = minY;
    placed.push(item);
  }

  return placed;
}

function chartHeightForWidthScaled(width: number, chartScale: number): number {
  const minChartHeight = Math.round(CHART_MIN_CONTAINER_HEIGHT * chartScale);
  const maxChartHeight = Math.round(CHART_MAX_CONTAINER_HEIGHT * chartScale);
  const containerHeight = Math.max(
    minChartHeight,
    Math.min(maxChartHeight, Math.round(width * CHART_ASPECT_RATIO)),
  );
  const rawTotal =
    TABLE_HEADER_MARGIN_TOP +
    TABLE_HEADER_HEIGHT +
    TABLE_WRAPPER_GAP +
    containerHeight;
  const rowSlots = Math.max(
    1,
    Math.round((rawTotal - TABLE_CHROME_HEIGHT) / TD_HEIGHT),
  );
  return TABLE_CHROME_HEIGHT + rowSlots * TD_HEIGHT;
}

function applyVerticalExpansion(layouts: TableLayout[], tables: TableData[]): TableLayout[] {
  const rowCountByName = new Map(tables.map((table) => [table.name, table.rows.length]));
  const expanded = layouts.map((layout) => ({ ...layout }));

  // Vertical fill optimization:
  // - Charts may expand freely to consume gaps.
  // - Tables may expand only by whole-row steps that can be rendered as filler rows,
  //   capped by TABLE_FILLER_ROW_RATIO of the table's current row count.
  for (const layout of expanded) {
    const bottom = layout.y + layout.height;
    let nextY = Number.POSITIVE_INFINITY;
    for (const other of expanded) {
      if (other.name === layout.name) continue;
      if (other.y < bottom) continue;
      const overlapX =
        layout.x < other.x + other.width && layout.x + layout.width > other.x;
      if (!overlapX) continue;
      nextY = Math.min(nextY, other.y);
    }

    if (!Number.isFinite(nextY)) continue;
    const available = nextY - V_GAP - bottom;
    if (available <= 0) continue;
    const extraRows = Math.floor(available / TD_HEIGHT);
    if (extraRows <= 0) continue;

    if (layout.isChart) {
      layout.height += extraRows * TD_HEIGHT;
      continue;
    }

    const currentRows = rowCountByName.get(layout.name) ?? 0;
    if (currentRows <= 0) continue;
    const maxExtraRows = Math.floor(currentRows * TABLE_FILLER_ROW_RATIO);
    if (maxExtraRows <= 0) continue;
    const allowedExtraRows = Math.min(extraRows, maxExtraRows);
    if (allowedExtraRows <= 0) continue;
    layout.height += allowedExtraRows * TD_HEIGHT;
  }

  return expanded;
}

// ═══════════════════════════════════════════════════════════════════════════
// Width Calculation (with ranges for flexible layout)
// ═══════════════════════════════════════════════════════════════════════════

interface ColumnWidthRange {
  min: number; // Minimum usable width (clamped at 240px per column)
  max: number; // Natural width (clamped at 400px per column)
  weight: number; // Unclamped content width for expansion weighting
  headerWidth: number; // Header-only width (never truncated)
  maxContentWidth: number; // Widest content width (unclamped)
}

interface TableWidthRange {
  min: number; // Sum of column mins + chrome (240px clamp)
  max: number; // Sum of natural widths + chrome (400px clamp)
  preferred: number; // Natural width based on content (400px clamp)
  minTable: number; // Explicit min-table size (240px clamp)
  naturalTable: number; // Explicit natural-table size (400px clamp)
  maxTable: number; // Explicit max-table size (natural + 40px/col)
  columnRanges: ColumnWidthRange[];
  weight: number; // Unclamped content width for expansion weighting
}

function calculateColumnWidthRange(
  columnName: string,
  rows: Array<Record<string, any>>,
  chip = false,
): ColumnWidthRange {
  // Header width (headers must always be fully visible without truncation)
  const headerWidth = Math.ceil(
    columnName.length * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH,
  );
  const headerMin = Math.max(MIN_COL_WIDTH, headerWidth);

  // Widest content in column (unclamped)
  let maxChars = columnName.length;
  for (const row of rows) {
    const value = row[columnName];
    const strValue = value == null ? "" : String(value);
    maxChars = Math.max(maxChars, strValue.length);
  }
  const maxContentWidth = Math.ceil(
    maxChars * CHAR_WIDTH + CELL_H_PADDING + SORT_ICON_WIDTH + (chip ? CHIP_EXTRA : 0),
  );

  // Column width bands
  const min = Math.max(headerMin, Math.min(240, maxContentWidth));
  const max = Math.max(headerMin, Math.min(MAX_COL_WIDTH, maxContentWidth));

  const weight = Math.max(headerWidth, maxContentWidth);
  return { min, max, weight, headerWidth, maxContentWidth };
}

function calculateTableWidthRange(
  table: TableData,
  chartScale: number,
): TableWidthRange & { height: number; isChart: boolean } {
  // Charts have fixed dimensions
  if (table.isChart) {
    const minTable = Math.round(CHART_MIN_WIDTH * chartScale);
    const naturalTable = Math.round(CHART_MAX_WIDTH * chartScale);
    const maxTable = Math.round(CHART_MAX_WIDTH * chartScale);
    return {
      min: minTable,
      max: naturalTable,
      preferred: naturalTable,
      minTable,
      naturalTable,
      maxTable,
      columnRanges: [], // No columns for charts
      weight: Math.round(CHART_MAX_WIDTH * chartScale),
      height: Math.round(CHART_BASE_HEIGHT * chartScale),
      isChart: true,
    };
  }

  const columnRanges = table.schema.map((col) =>
    calculateColumnWidthRange(col.name, table.rows, !!table.chipColumns?.includes(col.name)),
  );

  const headerFloor = Math.ceil(
    6 + // table-header horizontal padding left
      24 + // pin icon area
      8 + // title group gap
      Math.max(48, table.name.length * CHAR_WIDTH) + // readable label space
      6 + // actions gap
      24 + // eye button area
      6 + // actions gap
      24 + // trash button area
      6, // table-header horizontal padding right
  );

  const minFromColumns =
    columnRanges.reduce((sum, r) => sum + r.min, 0) + TABLE_BOX_BORDER;
  const naturalFromColumns =
    columnRanges.reduce((sum, r) => sum + r.max, 0) + TABLE_BOX_BORDER;

  const minTable = Math.max(headerFloor, minFromColumns);
  const naturalTable = Math.max(minTable, naturalFromColumns);
  const maxTable =
    columnRanges.reduce((sum, r) => sum + (r.max + 40), 0) + TABLE_BOX_BORDER;
  const preferred = naturalTable; // Natural width is max (show all content)
  const weight =
    columnRanges.reduce((sum, r) => sum + r.weight, 0) + TABLE_BOX_BORDER;

  // Height baseline: show up to 10 body rows before scrolling/expansion logic.
  const rowCount = Math.min(table.rows.length, 10);
  const height =
    TABLE_HEADER_MARGIN_TOP +
    TABLE_HEADER_HEIGHT +
    TABLE_WRAPPER_GAP +
    TH_HEIGHT +
    rowCount * TD_HEIGHT +
    TABLE_BOX_BORDER;

  return {
    min: minTable,
    max: naturalTable,
    preferred,
    minTable,
    naturalTable,
    maxTable,
    columnRanges,
    weight,
    height,
    isChart: false,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (inputs + constraints only)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Distribute available width among columns proportionally.
 * Each column gets expanded from its min toward its max based on available space.
 */
function distributeColumnWidths(
  columnRanges: ColumnWidthRange[],
  targetTableWidth: number,
): number[] {
  const tableChrome = TABLE_BOX_BORDER;
  const availableForColumns = targetTableWidth - tableChrome;

  const totalMin = columnRanges.reduce((sum, r) => sum + r.min, 0);
  const totalMax = columnRanges.reduce((sum, r) => sum + r.max, 0);

  if (availableForColumns <= totalMin) {
    // Can't shrink below min, use mins
    return columnRanges.map((r) => r.min);
  }

  if (availableForColumns >= totalMax) {
    // Have room for max, expand proportionally beyond max to fill
    const base = columnRanges.map((r) => r.max);
    const baseTotal = base.reduce((sum, w) => sum + w, 0);
    if (baseTotal === 0) return base;
    const extra = availableForColumns - baseTotal;
    if (extra <= 0) return base;

    const weights = columnRanges.map((r) => Math.max(1, r.weight));
    const weightTotal = weights.reduce((sum, w) => sum + w, 0);
    if (weightTotal === 0) return base;

    const withExtra = base.map(
      (w, idx) => w + Math.floor((extra * weights[idx]!) / weightTotal),
    );
    const distributed = withExtra.reduce((sum, w) => sum + w, 0);
    const remaining = availableForColumns - distributed;
    if (remaining <= 0) return withExtra;

    const remainderBuckets = weights
      .map((w, idx) => ({
        idx,
        rem: (extra * w) % weightTotal,
      }))
      .sort((a, b) => b.rem - a.rem);

    for (let i = 0; i < remaining; i += 1) {
      const target = remainderBuckets[i % remainderBuckets.length];
      if (target) withExtra[target.idx] = (withExtra[target.idx] ?? 0) + 1;
    }

    return withExtra;
  }

  // Distribute proportionally between min and max
  const totalStretch = totalMax - totalMin;
  if (totalStretch <= 0) {
    return columnRanges.map((r) => r.min);
  }
  const stretchFactor = (availableForColumns - totalMin) / totalStretch;

  return columnRanges.map((r) => {
    const stretch = (r.max - r.min) * stretchFactor;
    return Math.round(r.min + stretch);
  });
}

interface TableSpec {
  data: TableData;
  index: number;
  // Inputs for packing:
  // - min: table min width (columns clamped at 240px, never below headers).
  // - max: table natural width (columns clamped at 400px, never below headers).
  // - height: fixed height based on row count.
  min: number;
  max: number;
  preferred: number;
  height: number;
  columnRanges: ColumnWidthRange[];
  isChart: boolean;
}

function buildTableSpecs(tables: TableData[], chartScale: number): TableSpec[] {
  return tables.map((table, index) => {
    const range = calculateTableWidthRange(table, chartScale);
    return {
      data: table,
      index,
      min: range.minTable,
      max: range.maxTable,
      preferred: range.naturalTable,
      height: range.height,
      columnRanges: range.columnRanges,
      isChart: range.isChart,
    };
  });
}

export function computeLayout(
  tables: TableData[],
  containerWidth: number,
  options?: {
    singlePass?: boolean;
    chartScale?: number;
    skipPostExpansion?: boolean;
    fixedOrder?: boolean;
  },
): LayoutResult {
  const singlePass = options?.singlePass === true;
  const chartScale = options?.chartScale ?? 1;
  const skipPostExpansion = options?.skipPostExpansion === true;
  const fixedOrder = options?.fixedOrder === true;
  const hasCharts = tables.some((table) => table.isChart);

  if (!singlePass && hasCharts) {
    const probeScales = [1, 1.1, 1.2, 1.3, 1.4, 1.5];
    const probes = probeScales.map((scale) => ({
      scale,
      layout: computeLayout(tables, containerWidth, {
        singlePass: true,
        chartScale: scale,
        skipPostExpansion: true,
      }),
    }));

    const gapScore = (layout: LayoutResult) => {
      const usedArea = layout.tables.reduce(
        (sum, table) => sum + table.width * table.height,
        0,
      );
      const boundsArea = containerWidth * layout.totalHeight;
      return Math.max(0, boundsArea - usedArea);
    };

    let winner = probes[0]!;
    for (const probe of probes.slice(1)) {
      const probeScore = gapScore(probe.layout);
      const winnerScore = gapScore(winner.layout);
      if (probeScore < winnerScore - 0.5) {
        winner = probe;
      }
    }

    if (winner.scale === 1) {
      return computeLayout(tables, containerWidth, {
        singlePass: true,
        chartScale: 1,
      });
    }

    // Use winning probe only to derive a better placement order, then rebuild
    // fully at 100% scale so chart dimensions are never oversized.
    const order = winner.layout.tables
      .slice()
      .sort((a, b) => (a.y - b.y) || (a.x - b.x))
      .map((item) => item.name);
    const tableByName = new Map(tables.map((table) => [table.name, table]));
    const orderedTables: TableData[] = [];
    const seen = new Set<string>();
    for (const name of order) {
      const table = tableByName.get(name);
      if (!table || seen.has(name)) continue;
      orderedTables.push(table);
      seen.add(name);
    }
    for (const table of tables) {
      if (seen.has(table.name)) continue;
      orderedTables.push(table);
      seen.add(table.name);
    }

    return computeLayout(orderedTables, containerWidth, {
      singlePass: true,
      chartScale: 1,
      fixedOrder: true,
    });
  }

  if (!singlePass && !hasCharts) {
    return computeLayout(tables, containerWidth, {
      singlePass: true,
      chartScale: 1,
    });
  }

  const debugEnabled =
    typeof window !== "undefined" &&
    (window as unknown as { __MASONRY_DEBUG__?: boolean }).__MASONRY_DEBUG__ ===
      true;
  const debugLog = (...args: unknown[]) => {
    if (debugEnabled) {
      console.log("[masonry]", ...args);
    }
  };

  if (tables.length === 0 || containerWidth <= 0) {
    return { tables: [], totalHeight: 0 };
  }

  const specs = buildTableSpecs(tables, chartScale);
  debugLog("start", {
    containerWidth,
    tableCount: tables.length,
    specs: specs.map((s) => ({
      name: s.data.name,
      min: s.min,
      max: s.max,
      height: s.height,
      isChart: s.isChart,
    })),
  });

  type SkylineSegment = { x: number; y: number; width: number };
  const skyline: SkylineSegment[] = [{ x: 0, y: 0, width: containerWidth }];
  const splitSegmentAt = (x: number) => {
    for (let i = 0; i < skyline.length; i += 1) {
      const seg = skyline[i]!;
      const segEnd = seg.x + seg.width;
      if (x <= seg.x || x >= segEnd) continue;
      const leftWidth = x - seg.x;
      const rightWidth = segEnd - x;
      skyline[i] = { x: seg.x, y: seg.y, width: leftWidth };
      skyline.splice(i + 1, 0, { x, y: seg.y, width: rightWidth });
      return;
    }
  };

  const mergeSkyline = () => {
    for (let i = skyline.length - 1; i > 0; i -= 1) {
      const prev = skyline[i - 1]!;
      const curr = skyline[i]!;
      if (prev.y === curr.y && prev.x + prev.width === curr.x) {
        prev.width += curr.width;
        skyline.splice(i, 1);
      }
    }
  };

  const raiseSkyline = (x: number, width: number, y: number) => {
    if (width <= 0) return;
    const end = x + width;
    splitSegmentAt(x);
    splitSegmentAt(end);
    for (const seg of skyline) {
      if (seg.x >= x && seg.x < end) {
        seg.y = Math.max(seg.y, y);
      }
    }
    mergeSkyline();
  };

  const maxSkylineYInSpan = (x: number, width: number): number => {
    const end = x + width;
    let maxY = 0;
    for (const seg of skyline) {
      const segEnd = seg.x + seg.width;
      if (segEnd <= x) continue;
      if (seg.x >= end) break;
      maxY = Math.max(maxY, seg.y);
    }
    return maxY;
  };

  const findBottomLeftPlacement = (requiredWidth: number) => {
    let bestX = 0;
    let bestY = Number.POSITIVE_INFINITY;

    for (const seg of skyline) {
      const candidateX = seg.x;
      if (candidateX + requiredWidth > containerWidth) continue;
      const candidateY = maxSkylineYInSpan(candidateX, requiredWidth);
      if (candidateY < bestY || (candidateY === bestY && candidateX < bestX)) {
        bestX = candidateX;
        bestY = candidateY;
      }
    }

    if (bestY !== Number.POSITIVE_INFINITY) {
      return { x: bestX, y: bestY };
    }
    return { x: 0, y: maxSkylineYInSpan(0, containerWidth) };
  };

  const rowSpanLimitAtY = (startX: number, y: number): number => {
    let limit = containerWidth;
    for (const seg of skyline) {
      const segEnd = seg.x + seg.width;
      if (segEnd <= startX) continue;
      if (seg.y > y) {
        limit = Math.min(limit, Math.max(startX, seg.x));
        break;
      }
    }
    return limit;
  };

  const tableWeight = (spec: TableSpec) => {
    if (spec.columnRanges.length === 0) return Math.max(1, spec.max);
    return Math.max(
      1,
      spec.columnRanges.reduce((sum, col) => sum + col.weight, 0),
    );
  };

  const distributeRowWidths = (
    rowSpecs: TableSpec[],
    availableWidth: number,
  ): number[] => {
    if (rowSpecs.length === 0) return [];

    const minWidths = rowSpecs.map((spec) =>
      Math.min(spec.min, containerWidth),
    );
    const naturalMaxWidths = rowSpecs.map((spec) =>
      Math.max(
        Math.min(spec.min, containerWidth),
        Math.min(spec.max, containerWidth),
      ),
    );
    const preferredWidths = rowSpecs.map((spec) =>
      Math.max(
        Math.min(spec.min, containerWidth),
        Math.min(spec.preferred, containerWidth),
      ),
    );
    const gaps = H_GAP * Math.max(0, rowSpecs.length - 1);
    const totalMin = minWidths.reduce((sum, value) => sum + value, 0);
    const totalMax = naturalMaxWidths.reduce((sum, value) => sum + value, 0);

    if (rowSpecs.length === 1) {
      const min = minWidths[0]!;
      const max = naturalMaxWidths[0]!;
      return [Math.min(availableWidth, Math.max(min, max))];
    }

    if (availableWidth <= totalMin + gaps) {
      return minWidths;
    }

    if (availableWidth <= totalMax + gaps) {
      const extra = availableWidth - gaps - totalMin;
      const capacity = totalMax - totalMin;
      if (capacity <= 0) return minWidths;

      const widths = minWidths.map((min, idx) => {
        const stretch = naturalMaxWidths[idx]! - min;
        return min + Math.floor((extra * stretch) / capacity);
      });
      const distributed = widths.reduce((sum, value) => sum + value, 0);
      let remaining = totalMin + extra - distributed;
      if (remaining > 0) {
        const remainderOrder = rowSpecs
          .map((_, idx) => {
            const stretch = naturalMaxWidths[idx]! - minWidths[idx]!;
            return { idx, rem: (extra * stretch) % capacity };
          })
          .sort((a, b) => b.rem - a.rem);
        for (let i = 0; i < remaining; i += 1) {
          const target = remainderOrder[i % remainderOrder.length];
          if (!target) continue;
          const idx = target.idx;
          if (widths[idx]! < naturalMaxWidths[idx]!) {
            widths[idx] = (widths[idx] ?? 0) + 1;
          }
        }
      }
      return widths;
    }

    const widths = naturalMaxWidths.slice();
    const extra = availableWidth - gaps - totalMax;
    if (extra <= 0) return widths;

    const expandable = rowSpecs.map((_, idx) => idx);
    if (expandable.length === 0) return widths;

    const weights = rowSpecs.map(tableWeight);
    const weightTotal = expandable.reduce((sum, idx) => sum + weights[idx]!, 0);
    if (weightTotal <= 0) return widths;

    for (const idx of expandable) {
      widths[idx] =
        (widths[idx] ?? 0) + Math.floor((extra * weights[idx]!) / weightTotal);
    }
    const distributed = widths.reduce((sum, value) => sum + value, 0);
    const remaining = totalMax + extra - distributed;
    if (remaining <= 0) return widths;

    const remainderOrder = expandable
      .map((idx) => ({ idx, rem: (extra * weights[idx]!) % weightTotal }))
      .sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < remaining; i += 1) {
      const target = remainderOrder[i % remainderOrder.length];
      if (target) widths[target.idx] = (widths[target.idx] ?? 0) + 1;
    }
    return widths;
  };

  const layouts: TableLayout[] = [];
  const pending = specs.slice();
  let pass = 0;

  const pickAnchor = () => {
    if (fixedOrder) {
      return {
        anchorIndex: 0,
        placement: findBottomLeftPlacement(Math.min(pending[0]!.min, containerWidth)),
      };
    }

    if (skyline.length === 1) {
      const fullSpanIndex = pending.findIndex(
        (spec) => Math.min(spec.min, containerWidth) >= containerWidth - 0.5,
      );
      if (fullSpanIndex >= 0) {
        return {
          anchorIndex: fullSpanIndex,
          placement: findBottomLeftPlacement(containerWidth),
        };
      }
    }

    let bestIdx = 0;
    let bestPlacement = findBottomLeftPlacement(
      Math.min(pending[0]!.min, containerWidth),
    );
    for (let i = 1; i < pending.length; i += 1) {
      const candidate = pending[i]!;
      const placement = findBottomLeftPlacement(
        Math.min(candidate.min, containerWidth),
      );
      if (
        placement.y < bestPlacement.y ||
        (placement.y === bestPlacement.y && placement.x < bestPlacement.x) ||
        (placement.y === bestPlacement.y &&
          placement.x === bestPlacement.x &&
          Math.min(candidate.min, containerWidth) <
            Math.min(pending[bestIdx]!.min, containerWidth)) ||
        (placement.y === bestPlacement.y &&
          placement.x === bestPlacement.x &&
          Math.min(candidate.min, containerWidth) ===
            Math.min(pending[bestIdx]!.min, containerWidth) &&
          candidate.index < pending[bestIdx]!.index)
      ) {
        bestIdx = i;
        bestPlacement = placement;
      }
    }
    return { anchorIndex: bestIdx, placement: bestPlacement };
  };

  while (pending.length > 0) {
    pass += 1;
    const { anchorIndex, placement } = pickAnchor();
    const [anchor] = pending.splice(anchorIndex, 1);
    if (!anchor) break;

    const rowStartX = placement.x;
    const rowY = placement.y;
    const rowLimitX = rowSpanLimitAtY(rowStartX, rowY);
    const rowAvailableWidth = Math.max(0, rowLimitX - rowStartX);

    const rowSpecs: TableSpec[] = [anchor];
    let used = Math.min(anchor.min, containerWidth);
    while (pending.length > 0) {
      let pickedIndex = -1;
      for (let i = 0; i < pending.length; i += 1) {
        const candidate = pending[i]!;
        const minWidth = Math.min(candidate.min, containerWidth);
        const needed = rowSpecs.length === 0 ? minWidth : minWidth + H_GAP;
        if (used + needed <= rowAvailableWidth) {
          pickedIndex = i;
          break;
        }
      }
      if (pickedIndex === -1) break;
      const [picked] = pending.splice(pickedIndex, 1);
      if (!picked) break;
      const minWidth = Math.min(picked.min, containerWidth);
      rowSpecs.push(picked);
      used += rowSpecs.length === 1 ? minWidth : minWidth + H_GAP;
    }

    const rowWidths = distributeRowWidths(rowSpecs, rowAvailableWidth);
    if (rowSpecs.length === 1 && pending.length > 0) {
      const spec = rowSpecs[0]!;
      const ownMin = Math.min(spec.min, containerWidth);
      const ownMax = Math.max(ownMin, Math.min(spec.max, rowAvailableWidth));
      const current = ownMax;
      const minPending = pending.reduce(
        (min, p) => Math.min(min, Math.min(p.min, containerWidth)),
        Number.POSITIVE_INFINITY,
      );
      const canReserveSibling =
        Number.isFinite(minPending) &&
        rowAvailableWidth >= ownMin + H_GAP + minPending;
      if (canReserveSibling) {
        const maxWithoutBlocking = Math.max(
          0,
          rowAvailableWidth - (minPending + H_GAP),
        );
        rowWidths[0] = Math.max(ownMin, Math.min(current, maxWithoutBlocking));
      } else {
        // No sibling can fit in this row span even if this table were at minimum
        // width, so consume the full available span to avoid dead space.
        rowWidths[0] = Math.max(ownMin, rowAvailableWidth);
      }
    } else if (
      rowSpecs.length === 1 &&
      pending.length === 0 &&
      layouts.length > 0
    ) {
      const spec = rowSpecs[0]!;
      const ownMin = Math.min(spec.min, containerWidth);
      rowWidths[0] = Math.max(ownMin, rowAvailableWidth);
    }
    debugLog("row", {
      pass,
      anchor: anchor.data.name,
      rowY,
      rowStartX,
      rowLimitX,
      rowAvailableWidth,
      rowTables: rowSpecs.map((s) => ({
        name: s.data.name,
        min: s.min,
        max: s.max,
        height: s.height,
        isChart: s.isChart,
      })),
      rowWidths,
    });
    let x = rowStartX;
    for (let i = 0; i < rowSpecs.length; i += 1) {
      const spec = rowSpecs[i]!;
      const unclampedWidth = rowWidths[i] ?? Math.min(spec.min, containerWidth);
      const width = Math.max(1, Math.min(unclampedWidth, containerWidth - x));
      const height = spec.isChart
        ? chartHeightForWidthScaled(width, chartScale)
        : spec.height;
      const occY = rowY + height + V_GAP;
      debugLog("place", {
        name: spec.data.name,
        x,
        y: rowY,
        unclampedWidth,
        width,
        min: spec.min,
        max: spec.max,
        height,
        clampedMin: Math.min(spec.min, containerWidth),
      });

      layouts.push({
        name: spec.data.name,
        x,
        y: rowY,
        width,
        height,
        columnWidths: spec.isChart
          ? []
          : distributeColumnWidths(spec.columnRanges, width),
        isChart: spec.isChart,
      });

      const leftGutter = x > 0 ? RESERVE_GAP : 0;
      const rightGutter = x + width < containerWidth ? RESERVE_GAP : 0;
      const reservedStart = Math.max(0, x - leftGutter);
      const reservedEnd = Math.min(containerWidth, x + width + rightGutter);
      const reservedWidth = Math.max(1, reservedEnd - reservedStart);
      raiseSkyline(reservedStart, reservedWidth, occY);
      debugLog("skyline:table", {
        name: spec.data.name,
        x,
        width,
        reservedStart,
        reservedWidth,
        occY,
        skyline: skyline.map((seg) => ({ ...seg })),
      });

      x += width + H_GAP;
    }
  }

  if (debugEnabled) {
    const overlaps: Array<{ a: string; b: string }> = [];
    for (let i = 0; i < layouts.length; i += 1) {
      for (let j = i + 1; j < layouts.length; j += 1) {
        const a = layouts[i]!;
        const b = layouts[j]!;
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
        if (overlapX && overlapY) {
          overlaps.push({ a: a.name, b: b.name });
        }
      }
    }
    const outOfBounds = layouts
      .filter((l) => l.x < 0 || l.x + l.width > containerWidth)
      .map((l) => ({
        name: l.name,
        x: l.x,
        width: l.width,
        right: l.x + l.width,
        containerWidth,
      }));
    debugLog("summary", {
      layouts: layouts.map((l) => ({
        name: l.name,
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      })),
      overlaps,
      outOfBounds,
      finalSkyline: skyline.map((seg) => ({ ...seg })),
    });
  }

  if (skipPostExpansion) {
    const compacted = compactVertical(layouts);
    return { tables: compacted, totalHeight: totalHeightOf(compacted) };
  }

  const expanded = applyVerticalExpansion(layouts, tables);
  const compacted = compactVertical(expanded);
  return { tables: compacted, totalHeight: totalHeightOf(compacted) };
}
