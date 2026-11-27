import type { Viewport, XYPosition } from '@xyflow/react';

export type Mode = 'feature' | 'code';
export type Change = 'Added' | 'Modified' | 'Removed';
export type Evidence = { file: string; line: number; endLine: number };
export type AtlasNode = { id: string; label: string; kind: string; parent?: string; evidence?: Evidence; detail?: string; symbols?: string[]; change?: Change };
export type AtlasEdge = { id: string; source: string; target: string; kind: string; evidence?: Evidence };
export type Graph = { nodes: AtlasNode[]; edges: AtlasEdge[] };
export type Snapshot = { id: number; finishedAt: string; branch?: string; commit?: string; issues: string[]; code: Graph; feature: Graph; fileChanges: { path: string; change: Change }[] };
export type Project = { id: string; name: string; root: string };
export type Scan = { current?: { phase: string; percent: number }; history: { id: number; status: string; startedAt: string; finishedAt?: string; message?: string }[] };
export type View = { expanded: string[]; positions: Record<string, XYPosition>; viewport?: Viewport; direction: 'TB' | 'LR'; hidden: string[] };
export type Source = { first: number; last: number; changed: boolean; lines: string[] };
export type FolderBrowser = { path: string; parent: string | null; folders: { name: string; path: string }[] };

export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch('/api' + path, { method, headers: data === undefined ? undefined : { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.detail ?? 'Request failed (' + response.status + ')');
  }
  if (response.status === 204 || response.status === 202) return undefined as T;
  return response.json() as Promise<T>;
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem('systematlas:' + key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal<T>(key: string, value: T) {
  localStorage.setItem('systematlas:' + key, JSON.stringify(value));
}

export function modeView(project: string, mode: Mode): View {
  return readLocal(project + ':' + mode, { expanded: [mode + ':root'], positions: {}, direction: mode === 'code' ? 'LR' : 'TB', hidden: [] });
}

export function indexGraph(graph: Graph) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const children = new Map<string, AtlasNode[]>();
  const links = new Map<string, AtlasEdge[]>();
  for (const node of graph.nodes) {
    if (!node.parent) continue;
    const group = children.get(node.parent) ?? [];
    group.push(node);
    children.set(node.parent, group);
  }
  for (const edge of graph.edges) {
    for (const id of new Set([edge.source, edge.target])) {
      const group = links.get(id) ?? [];
      group.push(edge);
      links.set(id, group);
    }
  }
  return { nodes, children, links };
}

export function showAncestors(id: string, expanded: string[], nodes: Map<string, AtlasNode>) {
  const next = new Set(expanded);
  let parent = nodes.get(id)?.parent;
  while (parent) {
    next.add(parent);
    parent = nodes.get(parent)?.parent;
  }
  return [...next];
}

export type Direction = 'both' | 'incoming' | 'outgoing';

export function neighborhoodOf(start: string, links: Map<string, AtlasEdge[]>, direction: Direction, depth: number, limit: number) {
  const found = new Set([start]);
  const pending: [string, number][] = [[start, 0]];
  for (const [id, distance] of pending) {
    if (distance >= depth || found.size >= limit) continue;
    for (const edge of links.get(id) ?? []) {
      if (edge.kind === 'Contains' || edge.kind === 'Candidate endpoint') continue;
      const outgoing = edge.source === id;
      if (direction === 'incoming' && outgoing || direction === 'outgoing' && !outgoing) continue;
      const target = outgoing ? edge.target : edge.source;
      if (found.has(target)) continue;
      found.add(target);
      pending.push([target, distance + 1]);
      if (found.size >= limit) break;
    }
  }
  return found;
}

export function dependencyPath(start: string, end: string, links: Map<string, AtlasEdge[]>) {
  const pending = [start];
  const previous = new Map<string, string | undefined>([[start, undefined]]);
  for (const id of pending) {
    if (id === end) {
      const path: string[] = [];
      for (let item: string | undefined = id; item; item = previous.get(item)) path.unshift(item);
      return path;
    }
    for (const edge of links.get(id) ?? []) {
      if (edge.source !== id || !['Calls', 'References', 'HTTP calls', 'Implements', 'Inherits', 'Injects', 'Related', 'Routes to'].includes(edge.kind) || previous.has(edge.target)) continue;
      previous.set(edge.target, id);
      pending.push(edge.target);
    }
  }
  return [];
}

export function searchKey(value: string) {
  return value.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}

