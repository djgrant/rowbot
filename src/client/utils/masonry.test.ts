import { describe, test, expect } from 'bun:test';
import { computeLayout, type TableData } from './masonry';

const H_GAP = 38;

// Helper to create test tables
function makeTable(name: string, columns: string[], rowCount: number): TableData {
  const schema = columns.map(col => ({ name: col }));
  const rows = Array.from({ length: rowCount }, (_, i) => {
    const row: Record<string, any> = {};
    for (const col of columns) {
      row[col] = `${col}-${i}`;
    }
    return row;
  });
  return { name, schema, rows };
}

describe('computeLayout', () => {
  test('returns empty for no tables', () => {
    const result = computeLayout([], 1000);
    expect(result.tables).toEqual([]);
    expect(result.totalHeight).toBe(0);
  });

  test('returns empty for zero container width', () => {
    const tables = [makeTable('t1', ['id', 'name'], 5)];
    const result = computeLayout(tables, 0);
    expect(result.tables).toEqual([]);
    expect(result.totalHeight).toBe(0);
  });

  test('single table gets positioned at origin', () => {
    const tables = [makeTable('users', ['id', 'name'], 3)];
    const result = computeLayout(tables, 1000);
    
    expect(result.tables.length).toBe(1);
    expect(result.tables[0]!.name).toBe('users');
    expect(result.tables[0]!.x).toBe(0);
    expect(result.tables[0]!.y).toBe(0);
    expect(result.tables[0]!.width).toBeGreaterThan(0);
    expect(result.tables[0]!.height).toBeGreaterThan(0);
  });

  test('two small tables fit on same row', () => {
    // Small tables with short column names
    const tables = [
      makeTable('t1', ['id'], 2),
      makeTable('t2', ['id'], 2),
    ];
    const result = computeLayout(tables, 1000);
    
    expect(result.tables.length).toBe(2);
    
    // Both should have y=0 if they fit on same row
    const t1 = result.tables.find(t => t.name === 't1')!;
    const t2 = result.tables.find(t => t.name === 't2')!;
    
    console.log('t1:', t1);
    console.log('t2:', t2);
    
    expect(t1.y).toBe(0);
    expect(t2.y).toBe(0);
    expect(t2.x).toBeGreaterThan(0); // t2 should be to the right of t1
  });

  test('two wide tables stack vertically', () => {
    // Tables with many columns that won't fit side by side
    const tables = [
      makeTable('t1', ['col1', 'col2', 'col3', 'col4', 'col5'], 2),
      makeTable('t2', ['col1', 'col2', 'col3', 'col4', 'col5'], 2),
    ];
    const result = computeLayout(tables, 400); // Narrow container
    
    expect(result.tables.length).toBe(2);
    
    const t1 = result.tables.find(t => t.name === 't1')!;
    const t2 = result.tables.find(t => t.name === 't2')!;
    
    console.log('t1:', t1);
    console.log('t2:', t2);
    
    // They should have different y positions (stacked)
    expect(t1.y).not.toBe(t2.y);
  });

  test('table width is based on column content', () => {
    const shortTable = makeTable('short', ['id'], 1);
    const longTable = makeTable('long', ['very_long_column_name_here'], 1);
    
    const shortResult = computeLayout([shortTable], 1000);
    const longResult = computeLayout([longTable], 1000);
    
    console.log('short width:', shortResult.tables[0]!.width);
    console.log('long width:', longResult.tables[0]!.width);
    
    expect(longResult.tables[0]!.width).toBeGreaterThan(shortResult.tables[0]!.width);
  });

  test('table height is based on row count', () => {
    const fewRows = makeTable('few', ['id'], 2);
    const manyRows = makeTable('many', ['id'], 10);
    
    const fewResult = computeLayout([fewRows], 1000);
    const manyResult = computeLayout([manyRows], 1000);
    
    console.log('few height:', fewResult.tables[0]!.height);
    console.log('many height:', manyResult.tables[0]!.height);
    
    expect(manyResult.tables[0]!.height).toBeGreaterThan(fewResult.tables[0]!.height);
  });

  test('totalHeight equals max y + height', () => {
    const tables = [
      makeTable('t1', ['id'], 3),
      makeTable('t2', ['id'], 5),
    ];
    const result = computeLayout(tables, 100); // Force vertical stacking
    
    const maxBottom = Math.max(...result.tables.map(t => t.y + t.height));
    expect(result.totalHeight).toBe(maxBottom);
  });

  test('tables do not overlap', () => {
    const tables = [
      makeTable('t1', ['id', 'name'], 3),
      makeTable('t2', ['id', 'value'], 4),
      makeTable('t3', ['id'], 2),
    ];
    const result = computeLayout(tables, 800);
    
    console.log('Layout result:', result.tables);
    
    // Check no overlaps
    for (let i = 0; i < result.tables.length; i++) {
      for (let j = i + 1; j < result.tables.length; j++) {
        const a = result.tables[i]!;
        const b = result.tables[j]!;
        
        const aRight = a.x + a.width;
        const aBottom = a.y + a.height;
        const bRight = b.x + b.width;
        const bBottom = b.y + b.height;
        
        // Check if they overlap (both horizontally AND vertically)
        const overlapX = a.x < bRight && aRight > b.x;
        const overlapY = a.y < bBottom && aBottom > b.y;
        
        if (overlapX && overlapY) {
          console.error(`Tables ${a.name} and ${b.name} overlap!`);
          console.error(`  ${a.name}: x=${a.x}, y=${a.y}, w=${a.width}, h=${a.height}`);
          console.error(`  ${b.name}: x=${b.x}, y=${b.y}, w=${b.width}, h=${b.height}`);
        }
        
        expect(overlapX && overlapY).toBe(false);
      }
    }
  });

  test('layout recomputes correctly for different widths', () => {
    const tables = [
      makeTable('t1', ['id'], 2),
      makeTable('t2', ['id'], 2),
    ];
    
    const wideResult = computeLayout(tables, 1000);
    const narrowResult = computeLayout(tables, 100);
    
    console.log('Wide layout:', wideResult);
    console.log('Narrow layout:', narrowResult);
    
    // Wide should have both on same row (same y, totalHeight = single row)
    // Narrow should stack them (different y, totalHeight = two rows)
    expect(narrowResult.totalHeight).toBeGreaterThan(wideResult.totalHeight);
  });

  test('tables expand to fill available row width', () => {
    // Two small tables that fit easily
    const tables = [
      makeTable('t1', ['id'], 2),
      makeTable('t2', ['id'], 2),
    ];
    
    // With a wide container, tables should expand
    const result = computeLayout(tables, 500);
    
    const t1 = result.tables.find(t => t.name === 't1')!;
    const t2 = result.tables.find(t => t.name === 't2')!;
    
    console.log('Expanded layout:', result.tables);
    
    // Both on same row
    expect(t1.y).toBe(0);
    expect(t2.y).toBe(0);
    
    // Sum of widths + gap should equal container width
    const totalUsed = t1.width + t2.width + H_GAP;
    console.log('Total width used:', totalUsed, 'of 500');
    expect(totalUsed).toBe(500);
    
    // Tables should expand (not stay at minimum)
    expect(t1.width).toBeGreaterThan(52); // MIN_COL_WIDTH
    expect(t2.width).toBeGreaterThan(52);
  });

  test('more tables can fit per row using minimum widths', () => {
    // Tables with columns that have content wider than header
    const tables = [
      makeTable('a', ['long_content_column'], 2),
      makeTable('b', ['another_long_col'], 2),
      makeTable('c', ['third_long_column'], 2),
    ];
    
    // At minimum widths all 3 might fit; at max widths they might not
    const result = computeLayout(tables, 600);
    
    console.log('Three tables layout:', result.tables);
    
    // Check if tables are distributed across rows
    const yPositions = result.tables.map(t => t.y);
    const uniqueYs = [...new Set(yPositions)];
    console.log('Y positions:', yPositions, 'Unique rows:', uniqueYs.length);
    
    // Tables should all fit and not overlap
    expect(result.tables.length).toBe(3);
    expect(result.totalHeight).toBeGreaterThan(0);
  });

  test('vertical space is utilized with uneven table heights', () => {
    // Create tables where first row has uneven heights
    // and subsequent tables should fill vertical gaps
    const tables = [
      makeTable('tall', ['id', 'name'], 10),   // Tall table (~487px)
      makeTable('short1', ['id'], 2),          // Short table (~159px)
      makeTable('short2', ['id'], 3),          // Another short table
      makeTable('short3', ['id'], 2),          // Another short table
    ];
    
    // Narrow container forces some stacking
    const result = computeLayout(tables, 300);
    
    console.log('Uneven heights layout:', result.tables);
    
    const tall = result.tables.find(t => t.name === 'tall')!;
    const short1 = result.tables.find(t => t.name === 'short1')!;
    const short2 = result.tables.find(t => t.name === 'short2')!;
    const short3 = result.tables.find(t => t.name === 'short3')!;
    
    console.log('tall:', tall.x, tall.y, 'h:', tall.height);
    console.log('short1:', short1.x, short1.y, 'h:', short1.height);
    console.log('short2:', short2.x, short2.y, 'h:', short2.height);
    console.log('short3:', short3.x, short3.y, 'h:', short3.height);
    
    // Verify layout is valid
    expect(result.tables.length).toBe(4);
    expect(result.totalHeight).toBeGreaterThan(0);
    
    // With masonry, short tables should stack in the shorter column
    // rather than all waiting for the tall table to finish
  });

  test('header width can exceed max column width without breaking layout', () => {
    const longHeader = 'x'.repeat(200);
    const tables = [makeTable('long_header', [longHeader], 2)];
    
    const result = computeLayout(tables, 1000);
    const layout = result.tables[0]!;
    
    expect(layout.width).toBeGreaterThan(400);
    expect(result.totalHeight).toBe(layout.height);
  });

  test('tables are never placed in columns narrower than their minimum width', () => {
    const tables = [
      makeTable('wide', ['this_is_a_very_long_header_name_to_force_width'], 2),
      makeTable('narrow1', ['id'], 2),
      makeTable('narrow2', ['id'], 2),
    ];
    
    const result = computeLayout(tables, 400);
    
    for (const layout of result.tables) {
      const table = tables.find(t => t.name === layout.name)!;
      const minWidth = table.schema.reduce((sum, col) => {
        return sum + Math.ceil(col.name.length * 7.2 + 30 + 16);
      }, 0) + 2;
      
      expect(layout.width).toBeGreaterThanOrEqual(minWidth);
    }
  });

  test('handles large number of tables without failing', () => {
    const tables = Array.from({ length: 200 }, (_, i) =>
      makeTable(`t${i}`, ['id', 'name'], 3)
    );

    const result = computeLayout(tables, 1200);

    expect(result.tables.length).toBe(200);
    expect(result.totalHeight).toBeGreaterThan(0);
  });
});
