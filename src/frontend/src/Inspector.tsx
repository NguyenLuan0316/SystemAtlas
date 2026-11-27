import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronDown, FileCode2, GitBranch, Save, X } from 'lucide-react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { api } from './model';
import type { AtlasEdge, AtlasNode, Evidence, Graph, Mode, Snapshot, Source } from './model';
import { KindIcon } from './icons';

const tabs = ['Overview', 'Related Features', 'Source Evidence', 'References', 'Notes', 'Changes'] as const;
export type Tab = typeof tabs[number];
type Props = {
  project: string; snapshot: Snapshot; graph: Graph; mode: Mode; node?: AtlasNode; edge?: AtlasEdge; note: string; tab: Tab;
  onTab: (tab: Tab) => void; onSave: (text: string) => Promise<void>; onSelect: (id: string, mode?: Mode) => void;
  onClose: () => void; onCollapse: () => void; onResize: (event: PointerEvent) => void; onResizeKey: (event: KeyboardEvent) => void;
};

export function Inspector(props: Props) {
  const { node, edge, tab, graph, mode, snapshot } = props;
  const [draft, setDraft] = useState(props.note);
  const [notice, setNotice] = useState('');
  const codeNodes = new Map(snapshot.code.nodes.map(item => [item.id, item]));
  const graphNodes = new Map(graph.nodes.map(item => [item.id, item]));
  const linked = edge ? [] : graph.edges.filter(item => item.source === node?.id || item.target === node?.id);
  const symbols = node?.symbols?.flatMap(id => codeNodes.get(id) ?? []) ?? [];
  const features = mode === 'code' ? snapshot.feature.nodes.filter(item => item.symbols?.includes(node?.id ?? '') && item.change !== 'Removed') : [];
  const other = mode === 'feature' ? symbols[0] : features[0];
  const title = node?.label ?? edge?.kind;
  const [evidence, setEvidence] = useState(node?.evidence ?? edge?.evidence);
  const [source, setSource] = useState<Source>();
  const [sourceError, setSourceError] = useState('');

  useEffect(() => { setDraft(props.note); }, [props.note]);
  useEffect(() => {
    if (tab !== 'Source Evidence' || !evidence) return;
    let active = true;
    setSource(undefined);
    setSourceError('');
    const query = new URLSearchParams({ file: evidence.file, line: String(evidence.line), endLine: String(Math.max(evidence.endLine, evidence.line + 8)) });
    api<Source>('/projects/' + props.project + '/source?' + query).then(value => { if (active) setSource(value); })
      .catch((error: Error) => { if (active) setSourceError(error.message); });
    return () => { active = false; };
  }, [props.project, snapshot.id, tab, evidence]);

  const evidenceItems = [node?.evidence ?? edge?.evidence, ...symbols.slice(0, 15).map(item => item.evidence)]
    .filter((item): item is Evidence => Boolean(item)).filter((item, index, items) => items.findIndex(previous => previous.file === item.file && previous.line === item.line) === index);
  function jumpSource(item: Evidence) {
    setEvidence(item);
    props.onTab('Source Evidence');
  }
  function relation(item: AtlasEdge) {
    const isOutgoing = item.source === node?.id;
    const target = graphNodes.get(isOutgoing ? item.target : item.source);
    return target ? <button key={item.id} className="detail-row" onClick={() => props.onSelect(target.id)}>
      <KindIcon kind={target.kind} /><span title={target.detail}>{target.label}{mode === 'code' && target.parent && graphNodes.get(target.parent)?.kind === 'Class' && <em className="symbol-owner"> · {graphNodes.get(target.parent)?.label}</em>}</span><small>{isOutgoing ? 'Outgoing' : 'Incoming'} · {item.kind}</small><ArrowUpRight size={13} />
    </button> : null;
  }
  return <section className="inspector" aria-label="Node inspector">
    <div className="inspector-grip" role="separator" aria-label="Resize inspector" aria-orientation="horizontal" tabIndex={0} onPointerDown={props.onResize} onKeyDown={props.onResizeKey}><i /></div>
    <div className="inspector-top">
      {node ? <KindIcon kind={node.kind} size={15} /> : <GitBranch size={15} />}
      <strong title={title}>{title}</strong>
      {node?.change && <span className={'change-tag change-' + node.change.toLowerCase()}>{node.change}</span>}
      <div className="inspector-actions">
        {other && <button className="text-button map-mode" onClick={() => props.onSelect(other.id, mode === 'feature' ? 'code' : 'feature')}>
          View in {mode === 'feature' ? 'Code' : 'Feature'} Mode <ArrowUpRight size={14} />
        </button>}
        <button className="icon-button" title="Collapse inspector" aria-label="Collapse inspector" onClick={props.onCollapse}><ChevronDown size={16} /></button>
        <button className="icon-button" title="Clear selection" aria-label="Clear selection" onClick={props.onClose}><X size={15} /></button>
      </div>
    </div>
    <div className="inspector-tabs" role="tablist" aria-label="Inspector sections">
      {tabs.map(item => <button key={item} role="tab" aria-selected={item === tab} onClick={() => props.onTab(item)}>{item}</button>)}
    </div>
    <div className="inspector-content" role="tabpanel" aria-label={tab}>
      {tab === 'Overview' && (node ? <>
        <div className="inspector-description"><span className="eyebrow">{mode === 'feature' ? 'Description' : 'Symbol'}</span>
          <p>{node.detail ?? node.label}</p></div>
        <div className="inspector-meta"><span className="eyebrow">Type</span><span>{node.kind}</span>
          {mode === 'feature' && node.kind !== 'System' && <><span className="meta-separator" /><span className="eyebrow">Evidence status</span><span>Inferred from source</span></>}</div>
        {node.evidence && <div className="inspector-meta"><span className="eyebrow">Source</span>
          <button className="source-link" onClick={() => jumpSource(node.evidence!)}>{node.evidence.file.split('/').at(-1)}:{node.evidence.line} <ArrowUpRight size={12} /></button>
        </div>}
      </> : edge && <div className="relationship-summary">
        <button className="text-button" onClick={() => props.onSelect(edge.source)}>{graphNodes.get(edge.source)?.label}</button>
        <span>{edge.kind}</span><button className="text-button" onClick={() => props.onSelect(edge.target)}>{graphNodes.get(edge.target)?.label}</button>
        {edge.evidence && <button className="source-link" onClick={() => jumpSource(edge.evidence!)}><FileCode2 size={14} /> Source evidence</button>}
      </div>)}
      {tab === 'Related Features' && (mode === 'code'
        ? features.length ? features.map(item => <button key={item.id} className="detail-row" onClick={() => props.onSelect(item.id, 'feature')}><KindIcon kind={item.kind} /><span>{item.label}</span><ArrowUpRight size={13} /></button>) : <p className="muted">No feature mapping for this symbol.</p>
        : linked.some(item => item.kind === 'Related') ? linked.filter(item => item.kind === 'Related').map(relation) : <p className="muted">No discovered cross-feature relationships.</p>)}
      {tab === 'Source Evidence' && (evidenceItems.length ? <>
        <div className="evidence-strip">{evidenceItems.map(item => <button key={item.file + ':' + item.line} className="source-link"
          aria-pressed={evidence?.file === item.file && evidence.line === item.line} onClick={() => setEvidence(item)} title={item.file}><FileCode2 size={14} />{item.file.split('/').at(-1)}:{item.line}</button>)}</div>
        {sourceError ? <p role="alert">{sourceError}</p> : source ? <>
          {source.changed && <p className="muted">File changed since the latest scan. Refresh to update source locations.</p>}
          <pre className="source-code">{source.lines.map((line, index) => <div key={source.first + index}><span>{source.first + index}</span><code>{line}</code></div>)}</pre>
        </> : <p className="muted">Loading source…</p>}
      </> : <p className="muted">No source location was recorded for this selection.</p>)}
      {tab === 'References' && (mode === 'feature'
        ? symbols.length ? symbols.map(symbol => <button key={symbol.id} className="detail-row" onClick={() => props.onSelect(symbol.id, 'code')}><KindIcon kind={symbol.kind} /><span>{symbol.label}</span><small>{symbol.kind}</small><ArrowUpRight size={13} /></button>) : <p className="muted">No source symbols mapped to this selection.</p>
        : linked.some(item => item.kind !== 'Contains') ? linked.filter(item => item.kind !== 'Contains').map(relation) : <p className="muted">No semantic references were discovered.</p>)}
      {tab === 'Notes' && <div className="note-editor">
        <textarea aria-label="Selection notes" placeholder="Add a note…" value={draft} onChange={event => { setDraft(event.target.value); setNotice(''); }} />
        <div><button className="button" disabled={draft === props.note} onClick={() => {
          void props.onSave(draft).then(() => setNotice('Saved')).catch((error: Error) => setNotice(error.message));
        }}><Save size={14} /> Save note</button><small role="status">{notice}</small></div>
      </div>}
      {tab === 'Changes' && <>
        <p>{node?.change ? node.change + ' since the previous completed scan.' : 'No change recorded for this selection.'}</p>
        {snapshot.fileChanges.filter(file => file.path === node?.evidence?.file || file.path === edge?.evidence?.file).map(file => <div className="detail-row" key={file.path}><span>{file.path}</span><small className={'change-' + file.change.toLowerCase()}>{file.change}</small></div>)}
      </>}
    </div>
  </section>;
}

