/**
 * Masonry Layout Engine (Spec-driven)
 *
 * NOTE: Bin-packing/skyline code removed per request.
 * The actual packing algorithm is specified in docs/layout-spec.md.
 * This file currently implements a simple stacked fallback to keep
 * the app functional until the new algorithm is implemented.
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

// ═══════════════════════════════════════════════════════════════════════════
// Layout Computation (bin packing + upside-down skyline)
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

interface TableSpec {
  data: TableData;
  index: number;
  min: number;
  max: number;
  preferred: number;
  weight: number;
  height: number;
  columnRanges: ColumnWidthRange[];
  isChart: boolean;
}

interface SkylineSegment {
  x: number;
  y: number;
  width: number;
}

function buildTableSpecs(tables: TableData[]): TableSpec[] {
  return tables.map((table, index) => {
    const range = calculateTableWidthRange(table);
    return {
      data: table,
      index,
      min: range.min,
      max: range.max,
      preferred: range.preferred,
      weight: range.weight,
      height: range.height,
      columnRanges: range.columnRanges,
      isChart: range.isChart,
    };
  });
}

function mergeSkyline(segments: SkylineSegment[]): SkylineSegment[] {
  if (segments.length <= 1) return segments.slice();
  const merged: SkylineSegment[] = [];
  const sorted = segments.slice().sort((a, b) => a.x - b.x);
  let current = { ...sorted[0]! };
  for (let i = 1; i < sorted.length; i++) {
    const seg = sorted[i]!;
    if (current.x + current.width === seg.x && current.y === seg.y) {
      current.width += seg.width;
    } else {
      merged.push(current);
      current = { ...seg };
    }
  }
  merged.push(current);
  return merged;
}

function getSkylineYForRange(
  skyline: SkylineSegment[],
  start: number,
  end: number
): number {
  let maxY = 0;
  for (const seg of skyline) {
    const segEnd = seg.x + seg.width;
    if (segEnd <= start || seg.x >= end) continue;
    maxY = Math.max(maxY, seg.y);
  }
  return maxY;
}

function raiseSkylineRange(
  skyline: SkylineSegment[],
  start: number,
  end: number,
  newY: number
): SkylineSegment[] {
  const next: SkylineSegment[] = [];
  for (const seg of skyline) {
    const segStart = seg.x;
    const segEnd = seg.x + seg.width;
    if (segEnd <= start || segStart >= end) {
      next.push(seg);
      continue;
    }

    if (segStart < start) {
      next.push({ x: segStart, y: seg.y, width: start - segStart });
    }

    const overlapStart = Math.max(segStart, start);
    const overlapEnd = Math.min(segEnd, end);
    next.push({ x: overlapStart, y: Math.max(seg.y, newY), width: overlapEnd - overlapStart });

    if (segEnd > end) {
      next.push({ x: end, y: seg.y, width: segEnd - end });
    }
  }
  return mergeSkyline(next);
}

function compactLayouts(layouts: TableLayout[], containerWidth: number): TableLayout[] {
  const ordered = layouts.slice().sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
  let skyline: SkylineSegment[] = [{ x: 0, y: 0, width: containerWidth }];

  for (const layout of ordered) {
    const start = layout.x;
    const end = layout.x + layout.width;
    const y = getSkylineYForRange(skyline, start, end);
    layout.y = y;
    skyline = raiseSkylineRange(skyline, start, end, y + layout.height);
  }

  return ordered;
}

function maxFitCount(specs: TableSpec[], startIndex: number, width: number): number {
  let total = 0;
  let count = 0;
  for (let i = startIndex; i < specs.length; i++) {
    const min = specs[i]!.min;
    const nextTotal = total + min + (count > 0 ? GAP : 0);
    if (nextTotal > width) break;
    total = nextTotal;
    count += 1;
  }
  return count;
}

interface RowSelection {
  indices: number[];
  used: number;
  count: number;
  maxHeight: number;
  skipped: number;
  firstIndex: number;
}

interface CandidateSubset {
  indices: number[];
  used: number;
  maxHeight: number;
  skipped: number;
  firstIndex: number;
}

function listFittingSubsets(
  candidates: TableSpec[],
  width: number,
  windowSize = 12
): CandidateSubset[] {
  if (candidates.length === 0) return [];
  const window = candidates.slice(0, windowSize);
  const n = window.length;
  const totalMasks = 1 << n;
  const subsets: CandidateSubset[] = [];

  for (let mask = 1; mask < totalMasks; mask++) {
    let count = 0;
    let minTotal = 0;
    let gapCount = 0;
    let firstIndex = -1;
    let skipped = 0;
    let maxHeight = 0;

    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        if (firstIndex === -1) firstIndex = i;
        minTotal += window[i]!.min;
        maxHeight = Math.max(maxHeight, window[i]!.height);
        count += 1;
      } else {
        if (firstIndex !== -1) skipped += 1;
      }
    }

    gapCount = Math.max(0, count - 1);
    const used = minTotal + gapCount * GAP;
    if (used > width) continue;

    const indices: number[] = [];
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) indices.push(i);
    }

    subsets.push({ indices, used, maxHeight, skipped, firstIndex });
  }

  return subsets;
}

function selectRowSubset(
  candidates: TableSpec[],
  width: number,
  windowSize = 14
): RowSelection {
  if (candidates.length === 0) {
    return { indices: [], used: 0, count: 0, maxHeight: 0, skipped: 0, firstIndex: -1 };
  }

  const window = candidates.slice(0, windowSize);
  const n = window.length;
  const totalMasks = 1 << n;

  let best: RowSelection = {
    indices: [],
    used: 0,
    count: 0,
    maxHeight: 0,
    skipped: 0,
    firstIndex: -1,
  };

  for (let mask = 1; mask < totalMasks; mask++) {
    let count = 0;
    let minTotal = 0;
    let gapCount = 0;
    let firstIndex = -1;
    let skipped = 0;
    let maxHeight = 0;

    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        if (firstIndex === -1) firstIndex = i;
        minTotal += window[i]!.min;
        maxHeight = Math.max(maxHeight, window[i]!.height);
        count += 1;
      } else {
        if (firstIndex !== -1) skipped += 1;
      }
    }

    gapCount = Math.max(0, count - 1);
    const used = minTotal + gapCount * GAP;
    if (used > width) continue;

    const isBetter =
      best.indices.length === 0 ||
      maxHeight < best.maxHeight ||
      (maxHeight === best.maxHeight && used > best.used) ||
      (maxHeight === best.maxHeight && used === best.used && count > best.count) ||
      (maxHeight === best.maxHeight && used === best.used && count === best.count && skipped < best.skipped) ||
      (maxHeight === best.maxHeight && used === best.used && count === best.count && skipped === best.skipped && firstIndex < best.firstIndex);

    if (isBetter) {
      const indices: number[] = [];
      for (let i = 0; i < n; i++) {
        if (mask & (1 << i)) indices.push(i);
      }
      best = { indices, used, count, maxHeight, skipped, firstIndex };
    }
  }

  return best;
}

function selectRowGreedyBestFit(candidates: TableSpec[], width: number): RowSelection {
  const remaining = candidates.map((c, idx) => ({ c, idx }));
  const indices: number[] = [];
  let used = 0;
  let maxHeight = 0;
  let firstIndex = -1;

  while (remaining.length > 0) {
    let best = -1;
    for (let i = 0; i < remaining.length; i++) {
      const item = remaining[i]!;
      const nextUsed = indices.length === 0 ? item.c.min : used + GAP + item.c.min;
      if (nextUsed > width) continue;

      if (best === -1) {
        best = i;
        continue;
      }

      const bestItem = remaining[best]!;
      const better =
        item.c.height > bestItem.c.height ||
        (item.c.height === bestItem.c.height && item.c.min > bestItem.c.min) ||
        (item.c.height === bestItem.c.height && item.c.min === bestItem.c.min && item.idx < bestItem.idx);

      if (better) best = i;
    }

    if (best === -1) break;

    const chosen = remaining.splice(best, 1)[0]!;
    const nextUsed = indices.length === 0 ? chosen.c.min : used + GAP + chosen.c.min;
    used = nextUsed;
    indices.push(chosen.idx);
    if (firstIndex === -1 || chosen.idx < firstIndex) firstIndex = chosen.idx;
    maxHeight = Math.max(maxHeight, chosen.c.height);
  }

  if (indices.length === 0) {
    return { indices: [], used: 0, count: 0, maxHeight: 0, skipped: 0, firstIndex: -1 };
  }

  return {
    indices,
    used,
    count: indices.length,
    maxHeight,
    skipped: firstIndex === -1 ? 0 : firstIndex,
    firstIndex,
  };
}

function simulatePlacementResult(
  skyline: SkylineSegment[],
  segmentIndex: number,
  segment: SkylineSegment,
  remaining: TableSpec[],
  selection: CandidateSubset,
  containerWidth: number
): { height: number; unusedArea: number } {
  const tempSkyline = skyline.map(s => ({ ...s }));
  const tempLayouts: TableLayout[] = [];

  const selected = selection.indices.map(i => remaining[i]!);
  const selectedSet = new Set(selection.indices);
  const nextRemaining = remaining.filter((_, idx) => !selectedSet.has(idx));
  const remainingMins = nextRemaining.map(s => s.min);
  const widths = allocateRowWidths(selected, segment.width, remainingMins);
  placeGroupIntoSkyline(tempSkyline, segmentIndex, segment, selected, widths, tempLayouts);

  let tempRemaining = nextRemaining;

  while (tempRemaining.length > 0) {
    const merged = mergeSkyline(tempSkyline);
    merged.sort((a, b) => (a.y !== b.y ? a.y - b.y : a.x - b.x));
    let placed = false;

    for (let i = 0; i < merged.length; i++) {
      const seg = merged[i]!;
      const segIndex = tempSkyline.findIndex(s => s.x === seg.x && s.y === seg.y && s.width === seg.width);
      if (segIndex === -1) continue;

      const greedy = selectRowGreedyBestFit(tempRemaining, seg.width);
      if (greedy.indices.length === 0) continue;

      const group = greedy.indices.map(idx => tempRemaining[idx]!);
      const remove = new Set(greedy.indices);
      const futureRemaining = tempRemaining.filter((_, idx) => !remove.has(idx));
      const groupWidths = allocateRowWidths(group, seg.width, futureRemaining.map(s => s.min));
      placeGroupIntoSkyline(tempSkyline, segIndex, seg, group, groupWidths, tempLayouts);
      tempRemaining = tempRemaining.filter((_, idx) => !remove.has(idx));
      placed = true;
      break;
    }

    if (!placed) {
      const fallback = tempRemaining[0]!;
      const y = Math.max(...tempSkyline.map(s => s.y));
      const width = Math.max(fallback.min, Math.min(fallback.max, segment.width));
      tempLayouts.push({
        name: fallback.data.name,
        x: 0,
        y,
        width,
        height: fallback.height,
        columnWidths: fallback.isChart ? [] : distributeColumnWidths(fallback.columnRanges, width),
        isChart: fallback.isChart,
      });
      tempSkyline.splice(0, tempSkyline.length, { x: 0, y: y + fallback.height, width: segment.width });
      tempRemaining = tempRemaining.slice(1);
    }
  }

  const totalHeight = tempLayouts.reduce((max, l) => Math.max(max, l.y + l.height), 0);
  const usedArea = tempLayouts.reduce((sum, l) => sum + l.width * l.height, 0);
  const unusedArea = Math.max(0, totalHeight * containerWidth - usedArea);
  return { height: totalHeight, unusedArea };
}

function rebalanceWidthsForFuture(
  widths: number[],
  specs: TableSpec[],
  remainingMins: number[]
): number[] {
  if (remainingMins.length === 0) return widths;
  const target = Math.min(...remainingMins);
  if (widths.some(w => w >= target)) return widths;

  let bestIndex = -1;
  let bestDeficit = Infinity;
  let bestAvailable = 0;

  for (let i = 0; i < widths.length; i++) {
    const deficit = Math.max(0, target - (widths[i] ?? 0));
    if (deficit === 0) return widths;
    const available = widths.reduce((sum, w, j) => {
      if (j === i) return sum;
      return sum + Math.max(0, w - specs[j]!.min);
    }, 0);
    if (available >= deficit) {
      if (deficit < bestDeficit || (deficit === bestDeficit && available > bestAvailable)) {
        bestIndex = i;
        bestDeficit = deficit;
        bestAvailable = available;
      }
    }
  }

  if (bestIndex === -1) return widths;

  const adjusted = widths.slice();
  let remaining = bestDeficit;

  const donors = adjusted
    .map((w, i) => ({ i, spare: Math.max(0, w - specs[i]!.min) }))
    .filter(d => d.i !== bestIndex && d.spare > 0)
    .sort((a, b) => b.spare - a.spare);

  for (const donor of donors) {
    if (remaining <= 0) break;
    const take = Math.min(donor.spare, remaining);
    adjusted[donor.i] = (adjusted[donor.i] ?? 0) - take;
    remaining -= take;
  }

  if (remaining > 0) return widths;

  adjusted[bestIndex] = (adjusted[bestIndex] ?? 0) + bestDeficit;
  return adjusted;
}

// Allocate widths for a row.
// Objective: fit within min/max, prefer expansion, but optionally reserve
// horizontal space ("gap") large enough for a future table's min width.
function allocateRowWidths(
  specs: TableSpec[],
  width: number,
  remainingMins: number[] = []
): number[] {
  const gaps = GAP * Math.max(0, specs.length - 1);
  const available = width - gaps;
  const totalMin = specs.reduce((sum, s) => sum + s.min, 0);
  const totalMax = specs.reduce((sum, s) => sum + s.max, 0);
  const remainderRoom = Math.max(0, available - totalMin);

  // If we can afford it, reserve a gap large enough to fit the biggest
  // remaining table min width, so later rows can pack into this hole.
  let reservedGap = 0;
  if (remainingMins.length > 0 && remainderRoom > 0) {
    const sorted = remainingMins
      .filter(m => m > 0 && m <= remainderRoom)
      .sort((a, b) => a - b);
    if (sorted.length > 0) {
      reservedGap = sorted[sorted.length - 1]!;
    }
  }
  const effectiveAvailable = available - reservedGap;

  if (specs.length === 1) {
    const spec = specs[0]!;
    const capped = Math.min(spec.max, effectiveAvailable);
    return [Math.max(spec.min, capped)];
  }

  if (effectiveAvailable <= totalMin) {
    return rebalanceWidthsForFuture(specs.map(s => s.min), specs, remainingMins);
  }

  if (effectiveAvailable >= totalMax) {
    const widths = specs.map(s => s.max);
    let extra = effectiveAvailable - totalMax;
    if (extra <= 0) return widths;

    const order = specs
      .map((s, idx) => ({ idx, delta: s.max - s.min }))
      .sort((a, b) => a.delta - b.delta || a.idx - b.idx)
      .map(o => o.idx);

    let cursor = 0;
    while (extra > 0 && order.length > 0) {
      const idx = order[cursor % order.length]!;
      widths[idx] = (widths[idx] ?? 0) + 1;
      extra -= 1;
      cursor += 1;
    }
    return rebalanceWidthsForFuture(widths, specs, remainingMins);
  }

  const stretch = totalMax - totalMin;
  const factor = stretch > 0 ? (effectiveAvailable - totalMin) / stretch : 0;
  const raw = specs.map(s => s.min + (s.max - s.min) * factor);
  const widths = raw.map(v => Math.floor(v));
  let used = widths.reduce((sum, w) => sum + w, 0);
  let remaining = effectiveAvailable - used;

  const fractions = raw.map((v, idx) => ({ idx, frac: v - Math.floor(v) }));
  fractions.sort((a, b) => b.frac - a.frac);

  let cursor = 0;
  while (remaining > 0 && fractions.length > 0) {
    const idx = fractions[cursor % fractions.length]!.idx;
    const max = specs[idx]!.max;
    if ((widths[idx] ?? 0) < max) {
      widths[idx] = (widths[idx] ?? 0) + 1;
      remaining -= 1;
    }
    cursor += 1;
    if (cursor > fractions.length * 2) break;
  }

  if (remaining < 0) {
    const byFracAsc = fractions.slice().sort((a, b) => a.frac - b.frac);
    let cursorDown = 0;
    while (remaining < 0 && byFracAsc.length > 0) {
      const idx = byFracAsc[cursorDown % byFracAsc.length]!.idx;
      const min = specs[idx]!.min;
      if ((widths[idx] ?? 0) > min) {
        widths[idx] = (widths[idx] ?? 0) - 1;
        remaining += 1;
      }
      cursorDown += 1;
      if (cursorDown > byFracAsc.length * 2) break;
    }
  }

  return rebalanceWidthsForFuture(widths, specs, remainingMins);
}

function placeGroupIntoSkyline(
  skyline: SkylineSegment[],
  segmentIndex: number,
  segment: SkylineSegment,
  specs: TableSpec[],
  widths: number[],
  layouts: TableLayout[]
): void {
  const xStart = segment.x;
  const yStart = segment.y;
  let x = xStart;

  const heights = specs.map(s => s.height);
  const groupMaxHeight = heights.reduce((max, h) => Math.max(max, h), 0);

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!;
    const width = widths[i]!;
    const colWidths = spec.isChart ? [] : distributeColumnWidths(spec.columnRanges, width);

    layouts.push({
      name: spec.data.name,
      x,
      y: yStart,
      width,
      height: spec.height,
      columnWidths: colWidths,
      isChart: spec.isChart,
    });

    x += width;
    if (i < specs.length - 1) {
      x += GAP;
    }
  }

  const newSegments: SkylineSegment[] = [];
  let cursor = xStart;
  let usedWidth = 0;
  for (let i = 0; i < specs.length; i++) {
    const width = widths[i]!;
    const height = heights[i]!;
    newSegments.push({
      x: cursor,
      y: yStart + height,
      width,
    });
    cursor += width;
    usedWidth += width;
    if (i < specs.length - 1) {
      const gapHeight = Math.max(heights[i]!, heights[i + 1]!);
      newSegments.push({
        x: cursor,
        y: yStart + gapHeight,
        width: GAP,
      });
      cursor += GAP;
      usedWidth += GAP;
    }
  }

  const remainder = segment.width - usedWidth;
  if (remainder > 0) {
    newSegments.push({
      x: cursor,
      y: yStart,
      width: remainder,
    });
  }

  skyline.splice(segmentIndex, 1, ...newSegments);
}

/**
 * Main entry point: compute layout for tables.
 * Upside-down skyline bin-packing, respecting per-table min/max widths.
 */
export function computeLayout(
  tables: TableData[],
  containerWidth: number
): LayoutResult {
  if (tables.length === 0 || containerWidth <= 0) {
    return { tables: [], totalHeight: 0 };
  }

  const specs = buildTableSpecs(tables).sort((a, b) => a.index - b.index);
  let remaining = specs.slice();
  const layouts: TableLayout[] = [];
  let skyline: SkylineSegment[] = [{ x: 0, y: 0, width: containerWidth }];

  while (remaining.length > 0) {
    skyline = mergeSkyline(skyline);

    const sortedSegments = skyline.slice().sort((a, b) => {
      if (a.y !== b.y) return a.y - b.y;
      return a.x - b.x;
    });

    let chosenSegment: SkylineSegment | null = null;
    let chosenSegmentIndex = -1;
    let chosenSelection: RowSelection | null = null;

    let cursor = 0;
    while (cursor < sortedSegments.length) {
      const currentY = sortedSegments[cursor]!.y;
      const sameY: { segment: SkylineSegment; index: number }[] = [];
      for (let i = 0; i < skyline.length; i++) {
        const seg = skyline[i]!;
        if (seg.y === currentY) sameY.push({ segment: seg, index: i });
      }

      let bestForY: { segment: SkylineSegment; index: number; selection: RowSelection } | null = null;
      for (const entry of sameY) {
        const candidates =
          remaining.length > 40 ? [] : listFittingSubsets(remaining, entry.segment.width);
        if (candidates.length === 0) {
          const greedy = selectRowGreedyBestFit(remaining, entry.segment.width);
          if (greedy.indices.length === 0) continue;
          const selection = greedy;
          if (!bestForY) {
            bestForY = { segment: entry.segment, index: entry.index, selection };
          }
          continue;
        }

        let bestCandidate: CandidateSubset | null = null;
        let bestHeight = Infinity;
        let bestUnused = Infinity;

        for (const candidate of candidates) {
          const sim = simulatePlacementResult(
            skyline,
            entry.index,
            entry.segment,
            remaining,
            candidate,
            containerWidth
          );
          if (sim.height < bestHeight) {
            bestHeight = sim.height;
            bestUnused = sim.unusedArea;
            bestCandidate = candidate;
          } else if (sim.height === bestHeight) {
            if (sim.unusedArea < bestUnused) {
              bestUnused = sim.unusedArea;
              bestCandidate = candidate;
              continue;
            }
            if (sim.unusedArea > bestUnused || !bestCandidate) continue;
            const better =
              candidate.maxHeight < bestCandidate.maxHeight ||
              (candidate.maxHeight === bestCandidate.maxHeight && candidate.used > bestCandidate.used) ||
              (candidate.maxHeight === bestCandidate.maxHeight && candidate.used === bestCandidate.used && candidate.skipped < bestCandidate.skipped) ||
              (candidate.maxHeight === bestCandidate.maxHeight && candidate.used === bestCandidate.used && candidate.skipped === bestCandidate.skipped && candidate.firstIndex < bestCandidate.firstIndex);
            if (better) bestCandidate = candidate;
          }
        }

        if (!bestCandidate) continue;

        const selection: RowSelection = {
          indices: bestCandidate.indices,
          used: bestCandidate.used,
          count: bestCandidate.indices.length,
          maxHeight: bestCandidate.maxHeight,
          skipped: bestCandidate.skipped,
          firstIndex: bestCandidate.firstIndex,
        };

        if (!bestForY) {
          bestForY = { segment: entry.segment, index: entry.index, selection };
          continue;
        }

        const current = bestForY.selection;
        const better =
          selection.maxHeight < current.maxHeight ||
          (selection.maxHeight === current.maxHeight && selection.used > current.used) ||
          (selection.maxHeight === current.maxHeight && selection.used === current.used && selection.count > current.count) ||
          (selection.maxHeight === current.maxHeight && selection.used === current.used && selection.count === current.count && selection.skipped < current.skipped);

        if (better) {
          bestForY = { segment: entry.segment, index: entry.index, selection };
        }
      }

      if (bestForY) {
        chosenSegment = bestForY.segment;
        chosenSegmentIndex = bestForY.index;
        chosenSelection = bestForY.selection;
        break;
      }

      cursor += sameY.length;
    }

    if (!chosenSegment || chosenSegmentIndex < 0 || !chosenSelection || chosenSelection.indices.length === 0) {
      const fallback = remaining[0]!;
      const x = 0;
      const y = Math.max(...skyline.map(s => s.y));
      const width = Math.max(fallback.min, Math.min(fallback.max, containerWidth));
      const colWidths = fallback.isChart ? [] : distributeColumnWidths(fallback.columnRanges, width);

      layouts.push({
        name: fallback.data.name,
        x,
        y,
        width,
        height: fallback.height,
        columnWidths: colWidths,
        isChart: fallback.isChart,
      });

      skyline = [{ x: 0, y: y + fallback.height, width: containerWidth }];
      remaining = remaining.slice(1);
      continue;
    }

    const selected = chosenSelection.indices.map(i => remaining[i]!);
    const selectedSet = new Set(chosenSelection.indices);
    const remainingMins = remaining
      .filter((_, idx) => !selectedSet.has(idx))
      .map(s => s.min);
    const widths = allocateRowWidths(selected, chosenSegment.width, remainingMins);

    placeGroupIntoSkyline(
      skyline,
      chosenSegmentIndex,
      chosenSegment,
      selected,
      widths,
      layouts
    );

    remaining = remaining.filter((_, idx) => !selectedSet.has(idx));
  }

  // Final compaction: ensure all tables are dropped to the lowest possible y
  // given their x/widths. This makes the layout deterministic and minimizes
  // total height without any post-render adjustment.
  const compacted = compactLayouts(layouts, containerWidth);
  const totalHeight = compacted.reduce((max, l) => Math.max(max, l.y + l.height), 0);
  const result = { tables: compacted, totalHeight };

  if (typeof window !== 'undefined') {
    const debug =
      (window as any).__layoutDebug ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('layoutDebug') === '1');
    if (debug) {
      (window as any).__layoutDebugOutput = {
        containerWidth,
        tables: tables.map((t, i) => {
          const spec = specs.find(r => r.data.name === t.name) || null;
          return {
            index: i,
            name: t.name,
            isChart: t.isChart ?? false,
            min: spec?.min ?? null,
            max: spec?.max ?? null,
            height: spec?.height ?? null,
          };
        }),
        layout: result.tables,
      };
    }
  }

  return result;
}
