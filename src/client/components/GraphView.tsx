import { type Component, createEffect, onCleanup, createSignal, createMemo, untrack } from 'solid-js';
import { snapshots, currentSnapshotId, visibleTables } from '../stores/appStore';
import { buildGraphData, type GraphNode, type GraphEdge } from '../utils/helpers';

interface NodePosition {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
}

const GraphView: Component = () => {
  let containerRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let animationFrame: number | undefined;
  
  const [positions, setPositions] = createSignal<Map<string, NodePosition>>(new Map());
  const [hoveredNode, setHoveredNode] = createSignal<GraphNode | null>(null);
  const [draggingNode, setDraggingNode] = createSignal<string | null>(null);
  
  const snapshot = () => snapshots[currentSnapshotId()!];
  
  // Memoize graph data to avoid rebuilding on every access
  const graphData = createMemo(() => {
    const snap = snapshot();
    if (!snap) return { nodes: [], edges: [], connectedNodes: new Set<string>() };
    
    // Filter to only visible tables
    const visible = visibleTables();
    const filteredTables = Object.fromEntries(
      Object.entries(snap.tables).filter(([name]) => visible.has(name))
    );
    
    const data = buildGraphData(filteredTables);
    
    // Track which nodes have edges
    const connectedNodes = new Set<string>();
    for (const edge of data.edges) {
      connectedNodes.add(edge.from);
      connectedNodes.add(edge.to);
    }
    
    return { ...data, connectedNodes };
  });
  
  // Memoize color palette
  const tableColors = createMemo(() => {
    const tables = new Set(graphData().nodes.map(n => n.table));
    const colors = ['#4ade80', '#60a5fa', '#fb923c', '#f472b6', '#a78bfa', '#facc15'];
    const colorMap = new Map<string, string>();
    let i = 0;
    for (const table of tables) {
      colorMap.set(table, colors[i % colors.length]!);
      i++;
    }
    return colorMap;
  });
  
  // Initialize positions when graph data changes
  createEffect(() => {
    const data = graphData();
    if (!data.nodes.length || !containerRef) return;
    
    const width = containerRef.clientWidth || 600;
    const height = containerRef.clientHeight || 400;
    const centerX = width / 2;
    const centerY = height / 2;
    
    const newPositions = new Map<string, NodePosition>();
    // Use untrack to avoid infinite loop (we read positions but also set it)
    const existingPositions = untrack(() => positions());
    
    data.nodes.forEach((node, i) => {
      // Calculate card dimensions based on content
      const entries = Object.entries(node.data).slice(0, 4);
      const cardWidth = 120;
      const cardHeight = 20 + entries.length * 14 + 8;
      
      if (existingPositions.has(node.id)) {
        const existing = existingPositions.get(node.id)!;
        newPositions.set(node.id, { ...existing, width: cardWidth, height: cardHeight });
      } else {
        // Arrange in a circle initially
        const angle = (2 * Math.PI * i) / data.nodes.length;
        const radius = Math.min(width, height) * 0.3;
        newPositions.set(node.id, {
          x: centerX + radius * Math.cos(angle),
          y: centerY + radius * Math.sin(angle),
          vx: 0,
          vy: 0,
          width: cardWidth,
          height: cardHeight,
        });
      }
    });
    
    setPositions(newPositions);
  });
  
  // Force-directed layout simulation
  const simulate = () => {
    const data = graphData();
    const pos = new Map(positions());
    const currentDragging = draggingNode();
    
    if (!pos.size) {
      animationFrame = requestAnimationFrame(simulate);
      return;
    }
    
    const width = containerRef?.clientWidth || 600;
    const height = containerRef?.clientHeight || 400;
    
    // Apply forces
    for (const node of data.nodes) {
      const p = pos.get(node.id);
      if (!p || currentDragging === node.id) continue;
      
      // Repulsion from other nodes (stronger for cards)
      for (const other of data.nodes) {
        if (node.id === other.id) continue;
        const op = pos.get(other.id);
        if (!op) continue;
        
        const dx = p.x - op.x;
        const dy = p.y - op.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const minDist = (p.width + op.width) / 2 + 40;
        const force = (minDist * minDist * 3) / (dist * dist);
        
        p.vx += (dx / dist) * force;
        p.vy += (dy / dist) * force;
      }
      
      // Attraction along edges
      for (const edge of data.edges) {
        let otherId: string | null = null;
        if (edge.from === node.id) otherId = edge.to;
        if (edge.to === node.id) otherId = edge.from;
        if (!otherId) continue;
        
        const op = pos.get(otherId);
        if (!op) continue;
        
        const dx = op.x - p.x;
        const dy = op.y - p.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = dist * 0.01;
        
        p.vx += (dx / dist) * force;
        p.vy += (dy / dist) * force;
      }
      
      // Center gravity - pull toward center
      const dx = width / 2 - p.x;
      const dy = height / 2 - p.y;
      p.vx += dx * 0.008;
      p.vy += dy * 0.008;
      
      // Apply velocity with damping (higher = more stable)
      p.vx *= 0.85;
      p.vy *= 0.85;
      p.x += p.vx;
      p.y += p.vy;
      
      // Bounds
      p.x = Math.max(40, Math.min(width - 40, p.x));
      p.y = Math.max(40, Math.min(height - 40, p.y));
    }
    
    setPositions(pos);
    draw();
    animationFrame = requestAnimationFrame(simulate);
  };
  
  // Draw the graph
  const draw = () => {
    const canvas = canvasRef;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    const dpr = window.devicePixelRatio || 1;
    const width = containerRef?.clientWidth || 600;
    const height = containerRef?.clientHeight || 400;
    
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.scale(dpr, dpr);
    
    ctx.clearRect(0, 0, width, height);
    
    const data = graphData();
    const pos = positions();
    const colors = tableColors();
    const centerX = width / 2;
    const centerY = height / 2;
    
    // Draw subtle center anchor
    ctx.beginPath();
    ctx.arc(centerX, centerY, 6, 0, 2 * Math.PI);
    ctx.fillStyle = '#1a1a1a';
    ctx.fill();
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 1;
    ctx.stroke();
    
    // Draw edges with labels
    for (const edge of data.edges) {
      const from = pos.get(edge.from);
      const to = pos.get(edge.to);
      if (!from || !to) continue;
      
      const fromColor = colors.get(edge.fromTable) || '#4ade80';
      
      // Calculate edge connection points (from card edges, not centers)
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      const fromX = from.x + (from.width / 2) * Math.cos(angle);
      const fromY = from.y + (from.height / 2) * Math.sign(Math.sin(angle)) * Math.min(1, Math.abs(Math.sin(angle) * 2));
      const toX = to.x - (to.width / 2) * Math.cos(angle);
      const toY = to.y - (to.height / 2) * Math.sign(Math.sin(angle)) * Math.min(1, Math.abs(Math.sin(angle) * 2));
      
      // Draw line
      ctx.strokeStyle = fromColor + '88';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.lineTo(toX, toY);
      ctx.stroke();
      
      // Arrow head pointing to target
      const headLen = 8;
      ctx.beginPath();
      ctx.moveTo(toX, toY);
      ctx.lineTo(toX - headLen * Math.cos(angle - Math.PI / 6), toY - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(toX - headLen * Math.cos(angle + Math.PI / 6), toY - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fillStyle = fromColor;
      ctx.fill();
      
      // Edge label (FK column name)
      const midX = (fromX + toX) / 2;
      const midY = (fromY + toY) / 2;
      ctx.fillStyle = '#888';
      ctx.font = '9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      
      // Background for label
      const labelText = edge.fromColumn;
      const labelWidth = ctx.measureText(labelText).width + 6;
      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(midX - labelWidth / 2, midY - 7, labelWidth, 14);
      ctx.fillStyle = '#888';
      ctx.fillText(labelText, midX, midY);
    }
    
    // Draw node cards
    for (const node of data.nodes) {
      const p = pos.get(node.id);
      if (!p) continue;
      
      const color = colors.get(node.table) || '#4ade80';
      const isHovered = hoveredNode()?.id === node.id;
      const isDragging = draggingNode() === node.id;
      
      const x = p.x - p.width / 2;
      const y = p.y - p.height / 2;
      const entries = Object.entries(node.data).slice(0, 4);
      
      // Card shadow
      if (isHovered || isDragging) {
        ctx.fillStyle = color + '22';
        ctx.fillRect(x - 2, y - 2, p.width + 4, p.height + 4);
      }
      
      // Card background
      ctx.fillStyle = '#141414';
      ctx.fillRect(x, y, p.width, p.height);
      
      // Card border
      ctx.strokeStyle = isHovered || isDragging ? color : '#2a2a2a';
      ctx.lineWidth = isHovered || isDragging ? 2 : 1;
      ctx.strokeRect(x, y, p.width, p.height);
      
      // Header bar
      ctx.fillStyle = color + '33';
      ctx.fillRect(x, y, p.width, 18);
      
      // Table name in header
      ctx.fillStyle = color;
      ctx.font = 'bold 9px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.table.toUpperCase(), x + 6, y + 9);
      
      // Row data
      ctx.font = '9px ui-monospace, monospace';
      let rowY = y + 26;
      for (const [key, value] of entries) {
        // Key
        ctx.fillStyle = '#666';
        ctx.textAlign = 'left';
        const keyText = key.length > 6 ? key.slice(0, 5) + '…' : key;
        ctx.fillText(keyText, x + 6, rowY);
        
        // Value
        ctx.fillStyle = '#e0e0e0';
        ctx.textAlign = 'right';
        const valStr = String(value ?? '');
        const valText = valStr.length > 8 ? valStr.slice(0, 7) + '…' : valStr;
        ctx.fillText(valText, x + p.width - 6, rowY);
        
        rowY += 14;
      }
    }
  };
  
  // Mouse interaction
  const getNodeAtPosition = (x: number, y: number): GraphNode | null => {
    const data = graphData();
    const pos = positions();
    
    for (const node of data.nodes) {
      const p = pos.get(node.id);
      if (!p) continue;
      
      const left = p.x - p.width / 2;
      const right = p.x + p.width / 2;
      const top = p.y - p.height / 2;
      const bottom = p.y + p.height / 2;
      
      if (x >= left && x <= right && y >= top && y <= bottom) {
        return node;
      }
    }
    return null;
  };
  
  const handleMouseMove = (e: MouseEvent) => {
    if (!canvasRef) return;
    const rect = canvasRef.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    if (draggingNode()) {
      const pos = new Map(positions());
      const p = pos.get(draggingNode()!);
      if (p) {
        p.x = x;
        p.y = y;
        p.vx = 0;
        p.vy = 0;
        setPositions(pos);
      }
    } else {
      setHoveredNode(getNodeAtPosition(x, y));
    }
  };
  
  const handleMouseDown = (e: MouseEvent) => {
    if (!canvasRef) return;
    const rect = canvasRef.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    
    const node = getNodeAtPosition(x, y);
    if (node) {
      setDraggingNode(node.id);
    }
  };
  
  const handleMouseUp = () => {
    setDraggingNode(null);
  };
  
  // Start simulation once when component mounts
  let simulationStarted = false;
  createEffect(() => {
    const hasNodes = graphData().nodes.length > 0;
    if (hasNodes && !simulationStarted) {
      simulationStarted = true;
      animationFrame = requestAnimationFrame(simulate);
    }
  });
  
  onCleanup(() => {
    simulationStarted = false;
    if (animationFrame) {
      cancelAnimationFrame(animationFrame);
    }
  });

  return (
    <div ref={containerRef} class="graph-view-container">
      <canvas
        ref={canvasRef}
        class="graph-canvas"
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{ cursor: hoveredNode() ? 'grab' : 'default' }}
      />
      
      {graphData().nodes.length === 0 && (
        <div class="graph-empty">
          <span>No relationships to display</span>
          <span class="graph-empty-hint">Tables with foreign keys will appear as a connected graph</span>
        </div>
      )}
    </div>
  );
};

export default GraphView;
