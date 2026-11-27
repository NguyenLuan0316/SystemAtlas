import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Background, BackgroundVariant, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeProps, Viewport, XYPosition } from '@xyflow/react';
import dagre from '@dagrejs/dagre';
import { ChevronRight, ChevronDown, Minus, Plus, ScanLine } from 'lucide-react';
import { KindIcon } from './icons';
import type { AtlasEdge, AtlasNode, View } from './model';

type Tile = Node<{ node: AtlasNode; expanded: boolean; expandable: boolean; direction: View['direction']; toggle: (id: string) => void }, 'atlas'>;
type Props = {
  nodes: AtlasNode[]; edges: AtlasEdge[]; view: View; selected?: string; edgeId?: string; neighborhood: Set<string>; expanded: Set<string>; expandable: Set<string>;
  focus?: { id: string; tick: number }; fit: number; showMinimap: boolean;
  marked: string[]; onMarked: (ids: string[]) => void; onSelect: (id: string) => void; onEdge: (id: string) => void; onClear: () => void; onToggle: (id: string) => void;
  onDoubleClick: (id: string) => void; onPositions: (positions: Record<string, XYPosition>) => void; onViewport: (viewport: Viewport) => void;
};

export function nodeWidth(node: AtlasNode) {
  const minimum = node.kind === 'System' ? 180 : 144;
  const maximum = !node.id.startsWith('feature:') ? 314 : 248;
  return Math.max(minimum, Math.min(maximum, node.label.length * 7.4 + 84));
}

function atlasLayout(nodes: AtlasNode[], edges: AtlasEdge[], direction: View['direction']) {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: direction, ranksep: direction === 'TB' ? 43 : 76, nodesep: 25, edgesep: 12, marginx: 10, marginy: 10 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) graph.setNode(node.id, { width: nodeWidth(node), height: 42 });
  for (const edge of edges) {
    if (edge.kind === 'Contains' || direction === 'LR' && ['Calls', 'HTTP calls', 'Implements', 'Routes to'].includes(edge.kind)) {
      graph.setEdge(edge.source, edge.target, { weight: edge.kind === 'Contains' ? 5 : 1 }, edge.id);
    }
  }
  dagre.layout(graph);
  return Object.fromEntries(nodes.map(node => {
    const origin = graph.node(node.id);
    return [node.id, { x: origin.x - nodeWidth(node) / 2, y: origin.y - 21 }];
  }));
}

function featureLayout(nodes: AtlasNode[], edges: AtlasEdge[], saved: View['positions']) {
  const points: View['positions'] = {};
  const byId = new Map(nodes.map(node => [node.id, node]));
  const groups = new Map<string, AtlasNode[]>();
  const shared = sharedTargets(nodes, edges);
  for (const node of nodes) {
    const parent = node.parent && byId.has(node.parent) ? node.parent : '';
    const siblings = groups.get(parent) ?? [];
    siblings.push(node);
    groups.set(parent, siblings);
  }
  function row(items: AtlasNode[], center: number, y: number) {
    const total = items.reduce((width, node) => width + nodeWidth(node), 0) + Math.max(0, items.length - 1) * 24;
    let left = center - total / 2;
    for (const node of items) {
      const width = nodeWidth(node);
      const position = saved[node.id] ?? { x: left, y };
      points[node.id] = position;
      left += width + 24;
      const children = groups.get(node.id) ?? [];
      const anchor = position.x + width / 2;
      const band = children.length >= 4 && node.parent ? anchor * .35 + center * .65 : anchor;
      row(children.filter(child => !shared.has(child.id)), band, position.y + 91);
      row(children.filter(child => shared.has(child.id)), band, position.y + 182);
    }
  }
  row(groups.get('') ?? [], 0, 0);
  return points;
}

export function sharedTargets(nodes: AtlasNode[], edges: AtlasEdge[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const incoming = new Map<string, number>();
  for (const edge of edges) {
    const parent = byId.get(edge.target)?.parent;
    if (edge.kind !== 'Related' || !parent || parent !== byId.get(edge.source)?.parent) continue;
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  return new Set([...incoming].filter(([, count]) => count > 1).map(([id]) => id));
}

function placeNodes(nodes: AtlasNode[], edges: AtlasEdge[], view: View) {
  const featureTree = view.direction === 'TB' && nodes.some(node => node.id.startsWith('feature:'));
  const calculated = featureTree ? featureLayout(nodes, edges, view.positions) : atlasLayout(nodes, edges, view.direction);
  const known = nodes.find(node => view.positions[node.id]);
  const offset = known && !featureTree ? { x: view.positions[known.id].x - calculated[known.id].x, y: view.positions[known.id].y - calculated[known.id].y } : { x: 0, y: 0 };
  const positions: Record<string, XYPosition> = {};
  const placed = nodes.filter(node => view.positions[node.id]).map(node => ({ ...view.positions[node.id], width: nodeWidth(node) }));
  for (const node of nodes) {
    const saved = view.positions[node.id];
    if (saved) {
      positions[node.id] = saved;
      continue;
    }
    const width = nodeWidth(node);
    const point = { x: calculated[node.id].x + offset.x, y: calculated[node.id].y + offset.y };
    const parent = node.parent && positions[node.parent];
    if (parent && view.direction === 'TB') point.y = Math.max(point.y, parent.y + 85);
    if (parent && view.direction === 'LR') point.x = Math.max(point.x, parent.x + 210);
    while (placed.some(other => Math.abs(other.y - point.y) < 53 && other.x < point.x + width + 12 && other.x + other.width + 12 > point.x)) {
      if (view.direction === 'TB') point.x += width + 25;
      else point.y += 67;
    }
    positions[node.id] = point;
    placed.push({ ...point, width });
  }
  return positions;
}

function AtlasTile({ data, selected }: NodeProps<Tile>) {
  const { node, expanded, expandable, direction, toggle } = data;
  return <div className={'atlas-node ' + (selected ? 'is-selected ' : '') + 'node-' + node.kind.toLowerCase() + (node.change === 'Removed' ? ' node-removed' : '')} title={node.label}>
    <Handle type="target" position={direction === 'TB' ? Position.Top : Position.Left} isConnectable={false} />
    <KindIcon kind={node.kind} />
    <span className="node-label">{node.label}</span>
    {node.change && <span className={'change-dot change-' + node.change.toLowerCase()} title={node.change} />}
    {expandable && <button type="button" className="node-expand nodrag nopan" title={(expanded ? 'Collapse ' : 'Expand ') + node.label}
      aria-label={(expanded ? 'Collapse ' : 'Expand ') + node.label} aria-expanded={expanded}
      onDoubleClick={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); toggle(node.id); }}>
      {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
    </button>}
    <Handle type="source" position={direction === 'TB' ? Position.Bottom : Position.Right} isConnectable={false} />
  </div>;
}

const nodeTypes = { atlas: AtlasTile };

function Canvas(props: Props) {
  const flow = useReactFlow<Tile, Edge>();
  const { nodes, edges, view, onPositions } = props;
  const positions = useMemo(() => placeNodes(nodes, edges, view), [nodes, edges, view.direction, view.positions]);
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const fitRef = useRef(props.fit);
  const focusRef = useRef(0);
  const flowNodes = nodes.map<Tile>(node => ({
    id: node.id, type: 'atlas', position: positions[node.id], width: nodeWidth(node), height: 42, selected: props.selected === node.id || props.marked.includes(node.id),
    className: props.neighborhood.size && !props.neighborhood.has(node.id) ? 'unrelated' : '', ariaLabel: node.label,
    data: { node, expanded: props.expanded.has(node.id), expandable: props.expandable.has(node.id), direction: view.direction, toggle: props.onToggle },
  }));
  const shared = view.direction === 'TB' ? sharedTargets(nodes, edges) : new Set<string>();
  const flowEdges = edges.filter(edge => edge.kind !== 'Contains' || !shared.has(edge.target)).map<Edge>(edge => {
    const highlighted = edge.id === props.edgeId || edge.source === props.selected || edge.target === props.selected;
    const hierarchy = edge.kind === 'Contains';
    return {
      id: edge.id, source: edge.source, target: edge.target, type: 'smoothstep',
      className: highlighted ? 'edge-active' : props.neighborhood.size ? 'edge-muted' : '',
      ariaLabel: edge.kind, focusable: true, selected: edge.id === props.edgeId,
      label: edge.id === props.edgeId ? edge.kind : undefined, labelStyle: { fill: 'var(--accent-text)', fontSize: 11 },
      labelBgStyle: { fill: 'var(--panel)' }, labelBgPadding: [6, 4], labelBgBorderRadius: 3,
      markerEnd: hierarchy ? undefined : { type: MarkerType.ArrowClosed, color: 'var(--edge)', width: 13, height: 13 },
      style: { stroke: highlighted ? 'var(--accent)' : 'var(--edge)', strokeWidth: highlighted ? 1.8 : 1.25, strokeDasharray: edge.kind === 'Related' || edge.kind === 'References' ? '5 4' : undefined },
    };
  });

  useEffect(() => {
    const additions = Object.fromEntries(Object.entries(positions).filter(([id]) => !view.positions[id]));
    if (Object.keys(additions).length) onPositions(additions);
  }, [positions, view.positions, onPositions]);

  useEffect(() => {
    if (props.fit === fitRef.current) return;
    fitRef.current = props.fit;
    const id = requestAnimationFrame(() => { void flow.fitView({ padding: .1, duration: 150, maxZoom: 1.1 }); });
    return () => cancelAnimationFrame(id);
  }, [flow, props.fit]);

  useEffect(() => {
    if (!props.focus || props.focus.tick === focusRef.current) return;
    focusRef.current = props.focus.tick;
    const node = nodes.find(item => item.id === props.focus?.id);
    if (!node) return;
    const point = positionsRef.current[node.id];
    const timer = setTimeout(() => {
      void flow.setCenter(point.x + nodeWidth(node) / 2, point.y + 21, { zoom: Math.max(.8, Math.min(1.15, flow.getZoom())), duration: 150 });
    }, 80);
    return () => clearTimeout(timer);
  }, [flow, props.focus]);

  return <ReactFlow<Tile, Edge> nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} defaultViewport={view.viewport}
    fitView={!view.viewport} fitViewOptions={{ padding: .1, maxZoom: 1.1 }} minZoom={.2} maxZoom={2}
    onMoveEnd={(_, viewport) => props.onViewport(viewport)} onNodeClick={(event, node) => {
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) props.onSelect(node.id);
    }}
    onNodeDoubleClick={(_, node) => props.onDoubleClick(node.id)} onEdgeClick={(_, edge) => props.onEdge(edge.id)}
    multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
    onNodesChange={changes => {
      const selection = changes.filter(change => change.type === 'select');
      if (selection.length) {
        const marked = new Set(props.marked);
        for (const change of selection) {
          if (change.selected) marked.add(change.id);
          else marked.delete(change.id);
        }
        props.onMarked([...marked]);
      }
      const moves = changes.filter(change => change.type === 'position' && change.position);
      if (!moves.length) return;
      const updated = { ...positionsRef.current };
      for (const change of moves) if (change.type === 'position' && change.position) updated[change.id] = change.position;
      onPositions(updated);
    }}
    onPaneClick={props.onClear} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null} zoomOnDoubleClick={false}
    proOptions={{ hideAttribution: true }}>
    <Background variant={BackgroundVariant.Dots} gap={21} size={1.1} color="var(--dot)" />
    <Controls position="bottom-left" showZoom={false} showFitView={false} showInteractive={false} className="canvas-controls">
      <button aria-label="Zoom in" title="Zoom in" onClick={() => void flow.zoomIn()}><Plus size={15} /></button>
      <button aria-label="Zoom out" title="Zoom out" onClick={() => void flow.zoomOut()}><Minus size={15} /></button>
      <button aria-label="Fit view" title="Fit view" onClick={() => void flow.fitView({ padding: .1, maxZoom: 1.1, duration: 150 })}><ScanLine size={15} /></button>
    </Controls>
    {props.showMinimap && <MiniMap position="bottom-right" pannable zoomable nodeStrokeWidth={2} nodeColor={node => node.selected ? 'var(--accent)' : 'var(--minimap-node)'}
      maskColor="var(--minimap-mask)" nodeBorderRadius={5} ariaLabel="Graph minimap" />}
  </ReactFlow>;
}

export function GraphCanvas(props: Props) {
  const persist = useCallback((positions: Record<string, XYPosition>) => props.onPositions(positions), [props.onPositions]);
  return <ReactFlowProvider><Canvas {...props} onPositions={persist} /></ReactFlowProvider>;
}

