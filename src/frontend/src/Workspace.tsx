import { useCallback, useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Filter, Focus, Grid2X2, History, LayoutGrid, Maximize, Minimize, PanelLeftClose, PanelLeftOpen, PanelBottomOpen, Search, Waypoints } from 'lucide-react';
import { GraphCanvas } from './GraphCanvas';
import { Inspector } from './Inspector';
import type { Tab } from './Inspector';
import { KindIcon } from './icons';
import { api, dependencyPath, indexGraph, modeView, neighborhoodOf, readLocal, searchKey, showAncestors, writeLocal } from './model';
import type { AtlasNode, Direction, Mode, Project, Snapshot, View } from './model';

type Props = { project: Project; snapshot: Snapshot; notes: Record<string, string>; onNote: (target: string, text: string) => void; mode: Mode; onMode: (mode: Mode) => void; previous: boolean; onPrevious: () => void };
const limit = 150;
const featureBranchLimit = 10;

export function Workspace({ project, snapshot, notes, onNote, mode, onMode, previous, onPrevious }: Props) {
  const [views, setViews] = useState(() => ({ feature: modeView(project.id, 'feature'), code: modeView(project.id, 'code') }));
  const [selection, setSelection] = useState<Partial<Record<Mode, string>>>({});
  const [history, setHistory] = useState<{ mode: Mode; id: string }[]>([]);
  const [marked, setMarked] = useState<string[]>([]);
  const [traceStart, setTraceStart] = useState<string>();
  const [trace, setTrace] = useState<{ ids: string[]; message: string }>();
  const [direction, setDirection] = useState<Direction>('both');
  const [depth, setDepth] = useState(1);
  const [edgeId, setEdgeId] = useState<string>();
  const [tab, setTab] = useState<Tab>('Overview');
  const [query, setQuery] = useState('');
  const [sidebar, setSidebar] = useState(() => readLocal('explorer-width', 250));
  const [inspector, setInspector] = useState(() => readLocal('inspector-height', 250));
  const [leftOpen, setLeftOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [full, setFull] = useState(false);
  const [changesOnly, setChangesOnly] = useState(false);
  const [showRemoved, setShowRemoved] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [showReferences, setShowReferences] = useState(false);
  const [menu, setMenu] = useState<'Layout' | 'Filter'>();
  const [focus, setFocus] = useState<{ id: string; tick: number }>();
  const [focusState, setFocusState] = useState<{ mode: Mode; id: string }>();
  const focusOnly = focusState?.mode === mode ? focusState.id : undefined;
  const [fit, setFit] = useState(0);
  const [generation, setGeneration] = useState(0);
  const [palette, setPalette] = useState(false);
  const view = views[mode];
  const graph = snapshot[mode];
  const index = useMemo(() => indexGraph(graph), [graph]);
  const expanded = useMemo(() => new Set(view.expanded), [view.expanded]);
  const current = index.nodes.get(selection[mode] ?? '');
  const selectedEdge = graph.edges.find(edge => edge.id === edgeId);
  const target = selectedEdge?.id ?? current?.id;
  const root = index.nodes.get(mode + ':root');
  const related = useMemo(() => {
    const seed = focusOnly ?? current?.id;
    if (!seed && !selectedEdge) return new Set<string>();
    if (selectedEdge) return new Set([selectedEdge.source, selectedEdge.target]);
    if (mode === 'code' && focusOnly) {
      const neighbors = neighborhoodOf(seed!, index.links, direction, depth, limit);
      const owner = index.nodes.get(seed!)?.parent;
      if (owner) neighbors.add(owner);
      return neighbors;
    }
    const neighbors = (index.links.get(seed!) ?? []).map(edge => edge.source === seed ? edge.target : edge.source);
    return new Set([seed!, ...neighbors]);
  }, [current?.id, selectedEdge, focusOnly, index, mode, direction, depth]);

  useEffect(() => {
    if (!focus) return;
    const timer = window.setTimeout(() => setFocus(value => value?.tick === focus.tick ? undefined : value), 350);
    return () => window.clearTimeout(timer);
  }, [focus]);

  useEffect(() => { writeLocal('explorer-width', sidebar); }, [sidebar]);
  useEffect(() => { writeLocal('inspector-height', inspector); }, [inspector]);
  useEffect(() => {
    writeLocal(project.id + ':feature', views.feature);
    writeLocal(project.id + ':code', views.code);
  }, [project.id, views]);
  useEffect(() => {
    function handle(event: globalThis.KeyboardEvent) {
      if (event.key === 'Escape') {
        setFull(false);
        setPalette(false);
        setMenu(undefined);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPalette(value => !value);
      }
    }
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);

  const update = useCallback((which: Mode, transform: (old: View) => View) => {
    setViews(all => {
      const next = transform(all[which]);
      return next === all[which] ? all : { ...all, [which]: next };
    });
  }, []);

  function toggle(id: string) {
    update(mode, previous => ({ ...previous, expanded: expanded.has(id) ? previous.expanded.filter(item => item !== id) : [...previous.expanded, id] }));
  }
  function select(id: string, nextMode = mode, center = false, record = true) {
    if (record && current && (current.id !== id || nextMode !== mode)) {
      setHistory(items => [...items.slice(-49), { mode, id: current.id }]);
    }
    setMarked([]);
    if (traceStart && mode === 'code' && nextMode === mode && traceStart !== id) {
      const path = dependencyPath(traceStart, id, index.links);
      setTrace({ ids: path, message: path.length ? path.length + ' symbols in dependency path' : 'No outgoing dependency path to this symbol' });
      setTraceStart(undefined);
      if (path.length) setFit(value => value + 1);
    } else {
      setTrace(undefined);
    }
    const other = nextMode === mode ? index : indexGraph(snapshot[nextMode]);
    setSelection(value => ({ ...value, [nextMode]: id }));
    setEdgeId(undefined);
    setTab('Overview');
    setDetailsOpen(true);
    setFocusState(undefined);
    if (center || nextMode !== mode) {
      update(nextMode, old => ({ ...old, expanded: showAncestors(id, old.expanded, other.nodes), hidden: old.hidden.filter(item => item !== id) }));
      setFocus({ id, tick: Date.now() });
    }
    if (nextMode !== mode) {
      if (nextMode === 'code') setFocusState({ mode: nextMode, id });
      onMode(nextMode);
    }
  }
  function goBack() {
    const item = history.at(-1);
    if (!item) return;
    setHistory(history.slice(0, -1));
    select(item.id, item.mode, true, false);
  }
  function clear() {
    setMarked([]);
    setTrace(undefined);
    setTraceStart(undefined);
    setSelection(value => ({ ...value, [mode]: undefined }));
    setEdgeId(undefined);
    setFocusState(undefined);
  }
  function focusNode(id: string) {
    select(id, mode, true);
    setFocusState({ mode, id });
  }
  function relayout(direction: View['direction']) {
    update(mode, old => ({ ...old, positions: {}, viewport: undefined, direction }));
    setGeneration(value => value + 1);
    setMenu(undefined);
  }

  const visible = useMemo(() => {
    if (!root) return [];
    const valid = (node: AtlasNode) => (showRemoved || node.change !== 'Removed') && !view.hidden.includes(node.id);
    const selectedPath = new Set<string>();
    for (let node = current; node && !selectedPath.has(node.id); node = node.parent ? index.nodes.get(node.parent) : undefined) {
      selectedPath.add(node.id);
    }
    const ids = new Set<string>([root.id]);
    const pending = [root.id];
    while (pending.length && ids.size < limit) {
      const id = pending.shift()!;
      if (!expanded.has(id)) continue;
      const children = (index.children.get(id) ?? []).filter(valid);
      const branch = mode === 'feature' && id !== root.id && children.length > featureBranchLimit
        ? [...children.slice(0, featureBranchLimit), ...children.slice(featureBranchLimit).filter(node => selectedPath.has(node.id))]
        : children;
      for (const child of branch) {
        if (ids.size >= limit) break;
        ids.add(child.id);
        pending.push(child.id);
      }
    }
    if (trace?.ids.length && mode === 'code') {
      return trace.ids.slice(0, limit).flatMap(id => index.nodes.get(id) ?? []);
    }
    if (focusOnly) {
      return [...related].flatMap(id => {
        const node = index.nodes.get(id);
        return node && valid(node) ? [node] : [];
      }).slice(0, limit);
    }
    if (changesOnly) {
      const changes = graph.nodes.filter(node => valid(node) && node.change).slice(0, limit);
      return changes.length ? changes : [];
    }
    if (mode === 'code') {
      const seeds = [...ids].filter(id => expanded.has(id));
      for (const seed of seeds) {
        if (ids.size >= limit) break;
        for (const id of neighborhoodOf(seed, index.links, direction, depth, limit)) {
          const node = index.nodes.get(id);
          if (ids.size >= limit) break;
          if (node && valid(node)) ids.add(node.id);
        }
      }
    }
    return [...ids].map(id => index.nodes.get(id)!);
  }, [root, index, expanded, graph.nodes, showRemoved, changesOnly, focusOnly, related, mode, direction, depth, trace, view.hidden, current]);
  const visibleIds = useMemo(() => new Set(visible.map(node => node.id)), [visible]);
  const edges = useMemo(() => graph.edges.filter(edge => visibleIds.has(edge.source) && visibleIds.has(edge.target) && (showReferences || edge.kind !== 'References')), [graph.edges, visibleIds, showReferences]);
  const canvasNodes = useMemo(() => {
    if (mode !== 'code' || !focusOnly) return visible;
    const repeated = new Map<string, number>();
    for (const entry of visible) repeated.set(entry.label, (repeated.get(entry.label) ?? 0) + 1);
    return visible.map(entry => {
      const owner = entry.parent ? index.nodes.get(entry.parent) : undefined;
      return owner && owner.kind === 'Class' && (repeated.get(entry.label) ?? 0) > 1 ? { ...entry, label: owner.label + '.' + entry.label } : entry;
    });
  }, [mode, focusOnly, index.nodes, visible]);
  const expandable = useMemo(() => new Set(graph.nodes.filter(node => index.children.has(node.id) || mode === 'code' && (index.links.get(node.id) ?? []).some(edge => edge.kind !== 'Contains')).map(node => node.id)), [graph.nodes, index, mode]);
  const matches = query.trim() ? (palette ? (['feature', 'code'] as const).flatMap(which => snapshot[which].nodes.map(node => ({ node, which }))) : graph.nodes.map(node => ({ node, which: mode })))
    .filter(({ node }) => searchKey(node.label + ' ' + (node.evidence?.file ?? '') + ' ' + (notes[node.id] ?? '')).includes(searchKey(query.trim()))).slice(0, 36) : [];

  function resize(event: PointerEvent, panel: 'explorer' | 'inspector') {
    event.preventDefault();
    const origin = panel === 'explorer' ? event.clientX : event.clientY;
    const initial = panel === 'explorer' ? sidebar : inspector;
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    function move(native: globalThis.PointerEvent) {
      if (panel === 'explorer') setSidebar(Math.max(180, Math.min(420, initial + native.clientX - origin)));
      else setInspector(Math.max(160, Math.min(window.innerHeight - 265, initial + origin - native.clientY)));
    }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true });
  }
  function resizeKey(event: KeyboardEvent, panel: 'explorer' | 'inspector') {
    if (panel === 'explorer' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      setSidebar(value => Math.max(180, Math.min(420, value + (event.key === 'ArrowLeft' ? -12 : 12))));
    }
    if (panel === 'inspector' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      setInspector(value => Math.max(160, Math.min(window.innerHeight - 265, value + (event.key === 'ArrowDown' ? -12 : 12))));
    }
  }
  function tree(node: AtlasNode, depth = 0) {
    if (!showRemoved && node.change === 'Removed') return null;
    const open = expanded.has(node.id);
    const children = index.children.get(node.id) ?? [];
    return <div key={node.id}>
      <div className={'tree-item ' + (current?.id === node.id && !selectedEdge ? 'active' : '')} style={{ paddingLeft: 5 + depth * 14 }}>
        {children.length ? <button className="tree-toggle" aria-label={(open ? 'Collapse ' : 'Expand ') + node.label + ' in explorer'} aria-expanded={open} onClick={() => toggle(node.id)}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}</button> : <span className="tree-spacer" />}
        <button className="tree-label" title={node.label} onClick={() => select(node.id, mode, true)}><KindIcon kind={node.kind} /><span>{node.label}</span>
          {node.change && <i className={'change-dot change-' + node.change.toLowerCase()} title={node.change} />}</button>
      </div>
      {open && (mode === 'feature' ? children : children.slice(0, limit)).map(child => tree(child, depth + 1))}
    </div>;
  }
  const breadcrumb: AtlasNode[] = [];
  let crumb = current ?? root;
  while (crumb && breadcrumb.length < 4) {
    breadcrumb.unshift(crumb);
    crumb = crumb.parent ? index.nodes.get(crumb.parent) : undefined;
  }
  const positionUpdate = useCallback((positions: View['positions']) => update(mode, old => ({ ...old, positions: { ...old.positions, ...positions } })), [mode, update]);
  const viewportUpdate = useCallback((viewport: NonNullable<View['viewport']>) => update(mode, old =>
    old.viewport?.x === viewport.x && old.viewport?.y === viewport.y && old.viewport?.zoom === viewport.zoom ? old : { ...old, viewport }), [mode, update]);

  return <div className={'workspace ' + (full ? 'workspace-full' : '')} style={{ gridTemplateColumns: full ? '0 minmax(0, 1fr)' : (leftOpen ? sidebar : 38) + 'px minmax(0, 1fr)' }}>
    <aside className={'explorer ' + (!leftOpen ? 'explorer-collapsed' : '')} aria-label="Project explorer">
      <div className="explorer-heading"><span className="eyebrow">Workspace</span><button className="icon-button" title={leftOpen ? 'Collapse explorer' : 'Expand explorer'} aria-label={leftOpen ? 'Collapse explorer' : 'Expand explorer'} onClick={() => setLeftOpen(value => !value)}>{leftOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={16} />}</button></div>
      {leftOpen && <>
        <label className="search"><Search size={15} /><input placeholder={mode === 'feature' ? 'Search features…' : 'Search symbols…'} aria-label="Search workspace" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && matches[0]) select(matches[0].node.id, matches[0].which, true);
          if (event.key === 'Escape') setQuery('');
        }} /><button title="Search all modes" aria-label="Search all modes" onClick={() => setPalette(true)}><kbd>Ctrl K</kbd></button></label>
        <div className="explorer-section eyebrow">{query.trim() ? 'Search results' : mode === 'feature' ? 'Feature Explorer' : 'Code Explorer'}</div>
        <div className="tree-scroll">
          {query.trim() ? (matches.length ? matches.map(({ node, which }) => <button key={node.id} className="tree-row" onClick={() => select(node.id, which, true)}><KindIcon kind={node.kind} /><span>{node.label}</span></button>) : <p className="tree-empty">No matching nodes</p>) : root && tree(root)}
        </div>
        <div className="explorer-grip" role="separator" aria-orientation="vertical" aria-label="Resize explorer" tabIndex={0} onPointerDown={event => resize(event, 'explorer')} onKeyDown={event => resizeKey(event, 'explorer')} />
      </>}
    </aside>
    <main className="diagram">
      <div className="graph-toolbar">
        <div className="breadcrumbs">{history.length > 0 && <button className="icon-button" title="Previous selection" aria-label="Previous selection" onClick={goBack}><ArrowLeft size={14} /></button>}<Waypoints size={15} />{breadcrumb.map((node, i) => <span key={node.id}>{i > 0 && <ChevronRight size={12} />}<button onClick={() => select(node.id, mode, true)} title={node.label}>{node.label}</button></span>)}</div>
        <div className="graph-actions">
          {mode === 'code' && !!trace?.ids.length && <button className="text-button" onClick={() => { setTrace(undefined); setFit(value => value + 1); }}>Exit path</button>}
          {focusOnly && <button className="text-button" onClick={() => { setFocusState(undefined); setFit(value => value + 1); }}>Show hierarchy</button>}
          <button className="icon-button" aria-label="Focus neighborhood" title="Focus neighborhood" disabled={!current} onClick={() => current && focusNode(current.id)}><Focus size={16} /></button>
          <div className="menu-anchor"><button className="text-button" aria-expanded={menu === 'Layout'} onClick={() => setMenu(menu === 'Layout' ? undefined : 'Layout')}><LayoutGrid size={14} /> <span>Layout</span><ChevronDown size={12} /></button>
            {menu === 'Layout' && <div className="dropdown"><button onClick={() => relayout('TB')}>Top to bottom</button><button onClick={() => relayout('LR')}>Left to right</button><button onClick={() => relayout(view.direction)}>Reset positions</button></div>}
          </div>
          <div className="menu-anchor"><button className="text-button" aria-expanded={menu === 'Filter'} onClick={() => setMenu(menu === 'Filter' ? undefined : 'Filter')}><Filter size={14} /> <span>Filter</span><ChevronDown size={12} /></button>
            {menu === 'Filter' && <div className="dropdown filter-menu">
              <label><input type="checkbox" checked={changesOnly} onChange={event => setChangesOnly(event.target.checked)} /> Changed only</label>
              <label><input type="checkbox" checked={showRemoved} onChange={event => setShowRemoved(event.target.checked)} /> Show removed nodes</label>
              <label><input type="checkbox" checked={showReferences} onChange={event => setShowReferences(event.target.checked)} /> Draw reference edges</label>
              {mode === 'code' && <>
                <label>Direction <select aria-label="Relationship direction" value={direction} onChange={event => setDirection(event.target.value as Direction)}>
                  <option value="both">Both</option><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option>
                </select></label>
                <label>Depth <select aria-label="Relationship depth" value={depth} onChange={event => setDepth(Number(event.target.value))}>
                  {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>{value}</option>)}
                </select></label>
                <button disabled={!current} onClick={() => { setTraceStart(current?.id); setTrace(undefined); setMenu(undefined); }}>Trace dependencies from selection</button>
              </>}
              <button onClick={() => { onPrevious(); setMenu(undefined); }}><History size={14} />{previous ? 'Current snapshot' : 'Previous snapshot'}</button>
              <button disabled={!current} onClick={() => { if (current) update(mode, value => ({ ...value, hidden: [...value.hidden, current.id] })); setMenu(undefined); }}>Hide selected node</button>
              <button disabled={!view.hidden.length} onClick={() => { update(mode, value => ({ ...value, hidden: [] })); setMenu(undefined); }}>Show hidden nodes</button>
            </div>}
          </div>
          <span className="toolbar-divider" />
          <button className="icon-button" title="Toggle minimap" aria-label="Toggle minimap" aria-pressed={showMinimap} onClick={() => setShowMinimap(value => !value)}><Grid2X2 size={15} /></button>
          <button className="icon-button" title={full ? 'Exit fullscreen canvas' : 'Fullscreen canvas'} aria-label={full ? 'Exit fullscreen canvas' : 'Fullscreen canvas'} onClick={() => setFull(value => !value)}>{full ? <Minimize size={16} /> : <Maximize size={16} />}</button>
        </div>
      </div>
      <div className="canvas">
        {(previous || mode === 'code' && (traceStart || trace) || marked.length > 1) && <div className="snapshot-badge">
          {previous ? <><History size={13} /> Previous snapshot</> : traceStart ? 'Select the destination symbol for the dependency path' : trace?.message ?? (marked.length + ' nodes selected')}
        </div>}
        <GraphCanvas key={mode + ':' + generation} nodes={canvasNodes} edges={edges} view={view} expanded={expanded} expandable={expandable} selected={selectedEdge ? undefined : current?.id}
          edgeId={selectedEdge?.id} neighborhood={related} focus={focus} fit={fit} showMinimap={showMinimap} marked={marked} onMarked={setMarked} onSelect={select} onToggle={toggle} onClear={clear}
          onDoubleClick={focusNode} onEdge={id => { setEdgeId(id); setTab('Overview'); setDetailsOpen(true); }} onPositions={positionUpdate} onViewport={viewportUpdate} />
        {visible.length === 0 && <div className="canvas-message">No nodes match the current filter.</div>}
        {visible.length === limit && <div className="canvas-caption">{visible.length} visible nodes · use search to explore further</div>}
      </div>
      {!full && target && (detailsOpen ? <div className="inspector-size" style={{ height: inspector }}>
        <Inspector key={mode + ':' + target + ':' + previous} project={project.id} snapshot={snapshot} graph={graph} mode={mode} node={selectedEdge ? undefined : current} edge={selectedEdge}
          tab={tab} note={notes[target] ?? ''} onTab={setTab} onSelect={(id, which) => select(id, which, true)} onCollapse={() => setDetailsOpen(false)} onClose={clear}
          onResize={event => resize(event, 'inspector')} onResizeKey={event => resizeKey(event, 'inspector')}
          onSave={async text => { await api('/projects/' + project.id + '/notes', 'PUT', { target, text }); onNote(target, text); }} />
      </div> : <button className="inspector-closed" onClick={() => setDetailsOpen(true)}><PanelBottomOpen size={15} /> {current?.label ?? selectedEdge?.kind} <span>Open inspector</span></button>)}
    </main>
    {palette && <div className="palette-backdrop" onClick={() => setPalette(false)}><section className="palette" role="dialog" aria-label="Search all modes" onClick={event => event.stopPropagation()}>
      <label className="search"><Search size={16} /><input autoFocus value={query} placeholder="Search features, symbols, files or notes…" onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter' && matches[0]) { select(matches[0].node.id, matches[0].which, true); setPalette(false); setQuery(''); }
      }} /><kbd>Esc</kbd></label>
      <div className="palette-results">{matches.map(({ node, which }) => <button className="detail-row" key={node.id} onClick={() => { select(node.id, which, true); setPalette(false); setQuery(''); }}><KindIcon kind={node.kind} /><span>{node.label}</span><small>{which === 'feature' ? 'Feature' : 'Code'}</small></button>)}
        {!matches.length && <p className="muted">{query ? 'No matching results.' : 'Enter a search term.'}</p>}</div>
    </section></div>}
  </div>;
}

