import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertCircle, ChevronDown, Circle, FolderOpen, GitBranch, History, Layers3, Moon, Plus, RefreshCw, Settings, Sun, Trash2, Waypoints, X } from 'lucide-react';
import { ProjectDialog } from './ProjectDialog';
import { Workspace } from './Workspace';
import { api, readLocal, writeLocal } from './model';
import type { Mode, Project, Scan, Snapshot } from './model';
import '@xyflow/react/dist/style.css';
import './styles.css';

function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [active, setActive] = useState(() => readLocal('active-project', ''));
  const [mode, setMode] = useState<Mode>(() => readLocal('mode', 'feature'));
  const [theme, setTheme] = useState(() => readLocal('theme', 'dark'));
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [snapshotProject, setSnapshotProject] = useState('');
  const [previousSnapshot, setPreviousSnapshot] = useState<Snapshot>();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [scan, setScan] = useState<Scan>();
  const [busy, setBusy] = useState(false);
  const [previous, setPrevious] = useState(false);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<'project' | 'settings' | 'history'>();
  const [add, setAdd] = useState(false);
  const [remove, setRemove] = useState(false);
  const project = projects.find(item => item.id === active);
  const displayed = previous ? previousSnapshot : snapshot;
  const latest = scan?.history[0];

  useEffect(() => { document.documentElement.dataset.theme = theme; writeLocal('theme', theme); }, [theme]);
  useEffect(() => { writeLocal('mode', mode); }, [mode]);

  useEffect(() => {
    api<Project[]>('/projects').then(list => {
      setProjects(list);
      setActive(id => list.some(item => item.id === id) ? id : list[0]?.id ?? '');
    }).catch((error: Error) => setError(error.message));
  }, []);

  const refreshData = useCallback(async (id: string, alive: () => boolean) => {
    const [value, previousValue, nextNotes, scans] = await Promise.all([
      api<Snapshot | undefined>('/projects/' + id + '/snapshot'),
      api<Snapshot | undefined>('/projects/' + id + '/snapshot?previous=true'),
      api<Record<string, string>>('/projects/' + id + '/notes'),
      api<Scan>('/projects/' + id + '/scan'),
    ]);
    if (!alive()) return;
    setSnapshot(value);
    setSnapshotProject(id);
    setPreviousSnapshot(previousValue);
    setNotes(nextNotes);
    setScan(scans);
    setBusy(Boolean(scans.current));
  }, []);

  useEffect(() => {
    setPrevious(false);
    if (!active) return;
    let alive = true;
    writeLocal('active-project', active);
    refreshData(active, () => alive).catch((error: Error) => { if (alive) setError(error.message); });
    return () => { alive = false; };
  }, [active, refreshData]);

  useEffect(() => {
    if (!active || !busy) return;
    let alive = true;
    let timer: number;
    async function poll() {
      try {
        const status = await api<Scan>('/projects/' + active + '/scan');
        if (!alive) return;
        setScan(status);
        if (status.current) timer = window.setTimeout(poll, 350);
        else {
          await refreshData(active, () => alive);
          if (alive && status.history[0]?.status === 'Failed') setError(status.history[0].message ?? 'Scan failed.');
        }
      } catch (error) {
        if (alive) { setError((error as Error).message); setBusy(false); }
      }
    }
    timer = window.setTimeout(poll, 350);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [active, busy, refreshData]);

  async function startScan(id: string) {
    await api('/projects/' + id + '/scan', 'POST');
    setPrevious(false);
    setError('');
    setBusy(true);
  }
  async function openProject(root: string, name: string) {
    const item = await api<Project>('/projects', 'POST', { root, name });
    await startScan(item.id);
    setProjects(list => list.some(project => project.id === item.id) ? list : [...list, item]);
    setActive(item.id);
    setAdd(false);
  }
  function choose(id: string) {
    if (id !== active) {
      setSnapshot(undefined);
      setPreviousSnapshot(undefined);
      setScan(undefined);
      setBusy(false);
      setActive(id);
    }
    setMenu(undefined);
    setError('');
  }
  function run(action: () => Promise<unknown>) {
    void action().catch((error: Error) => setError(error.message));
  }
  async function forget() {
    if (!project) return;
    await api('/projects/' + project.id, 'DELETE');
    const list = projects.filter(item => item.id !== project.id);
    setProjects(list);
    setRemove(false);
    choose(list[0]?.id ?? '');
  }

  return <div className="app" onKeyDown={event => { if (event.key === 'Escape') setMenu(undefined); }}>
    <header className="topbar">
      <div className="top-left">
        <div className="brand"><span className="brand-mark"><Layers3 size={16} strokeWidth={2.4} /></span><span>SystemAtlas</span></div>
        <span className="topbar-divider" />
        <div className="menu-anchor">
          <button className="project-selector text-button" aria-expanded={menu === 'project'} onClick={() => setMenu(menu === 'project' ? undefined : 'project')}>
            <FolderOpen size={15} /><span>{project?.name ?? 'Select project'}</span><ChevronDown size={13} />
          </button>
          {menu === 'project' && <div className="dropdown project-menu">
            {projects.map(item => <button key={item.id} className={item.id === active ? 'current' : ''} title={item.root} onClick={() => choose(item.id)}><FolderOpen size={15} />{item.name}</button>)}
            <button onClick={() => { setMenu(undefined); setAdd(true); }}><Plus size={15} />Open source folder</button>
          </div>}
        </div>
      </div>
      <div className="mode-switch" aria-label="Graph mode">
        <button aria-pressed={mode === 'code'} onClick={() => setMode('code')}>Code Mode</button>
        <button aria-pressed={mode === 'feature'} onClick={() => setMode('feature')}>Feature Mode</button>
      </div>
      <div className="top-actions">
        <button className="button refresh" disabled={!project || busy} onClick={() => project && run(() => startScan(project.id))}><RefreshCw size={15} />{busy ? 'Scanning…' : snapshot ? 'Refresh' : 'Scan'}</button>
        <div className="menu-anchor">
          <button className="icon-button settings" title="Settings" aria-label="Settings" aria-expanded={menu === 'settings'} onClick={() => setMenu(menu === 'settings' ? undefined : 'settings')}><Settings size={18} /></button>
          {menu === 'settings' && <div className="dropdown dropdown-right">
            <button onClick={() => { setTheme(theme === 'dark' ? 'light' : 'dark'); setMenu(undefined); }}>{theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}{theme === 'dark' ? 'Light theme' : 'Dark theme'}</button>
            {project && <button disabled={busy} onClick={() => { setMenu(undefined); run(() => startScan(project.id)); }}><RefreshCw size={15} />Full rescan</button>}
            {project && <button disabled={busy} onClick={() => { setMenu(undefined); setRemove(true); }}><Trash2 size={15} />Remove project</button>}
          </div>}
        </div>
      </div>
    </header>
    {error && <div className="error-bar" role="alert"><AlertCircle size={15} /><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></button></div>}
    {project && displayed && snapshotProject === active
      ? <Workspace key={project.id} project={project} snapshot={displayed} notes={notes} onNote={(key, text) => setNotes(old => ({ ...old, [key]: text }))}
        mode={mode} onMode={setMode} previous={previous}
        onPrevious={() => { if (previousSnapshot) setPrevious(value => !value); else setError('A previous snapshot is available after two completed scans.'); }} />
      : <main className="empty-workspace">
        <div className="empty-content"><span className="empty-icon"><Waypoints size={25} /></span>
          <h1>{busy ? 'Scanning source' : project ? 'Project ready to scan' : 'Open a source folder'}</h1>
          <p>{busy ? (scan?.current?.phase ?? 'Indexing source files') : project ? project.root : 'Select a local project to explore its code and features.'}</p>
          {busy ? <progress aria-label="Scan progress" max={100} value={scan?.current?.percent ?? 5} />
            : <button className="button primary" onClick={() => project ? run(() => startScan(project.id)) : setAdd(true)}>{project ? <RefreshCw size={15} /> : <FolderOpen size={15} />}{project ? 'Scan project' : 'Open source folder'}</button>}
        </div>
      </main>}
    <footer className="statusbar">
      <span className="status-label" role="status"><Circle size={8} className={busy ? 'status-pending' : latest?.status === 'Failed' ? 'status-failed' : snapshot ? 'status-ok' : ''} fill="currentColor" />
        {busy ? (scan?.current?.phase ?? 'Indexing source files') + ' · ' + (scan?.current?.percent ?? 5) + '%' : latest?.status === 'Failed' ? 'Scan failed' : latest?.status === 'Cancelled' ? 'Scan cancelled' : snapshot ? 'Scan completed' : 'Ready'}
      </span>
      {busy && project && <button onClick={() => run(() => api('/projects/' + project.id + '/scan', 'DELETE'))}>Cancel scan</button>}
      {displayed?.branch && <span className="status-label" title={displayed.commit}><GitBranch size={12} />{displayed.branch}{displayed.commit && <span className="commit">{displayed.commit}</span>}</span>}
      <div className="status-spacer" />
      {displayed && <span className="status-count">{displayed[mode].nodes.filter(node => node.change !== 'Removed').length} {mode === 'feature' ? 'nodes' : 'symbols'}</span>}
      {project && <div className="menu-anchor">
        <button className="status-label" aria-expanded={menu === 'history'} onClick={() => setMenu(menu === 'history' ? undefined : 'history')}><History size={13} /> Scan history{displayed?.issues.length ? ' · ' + displayed.issues.length + ' issues' : ''}</button>
        {menu === 'history' && <div className="dropdown history-menu dropdown-right"><strong>Scan history</strong>
          {scan?.history.length ? scan.history.map(item => <div key={item.id} className="history-item" title={item.message}>{item.status}<small>{new Date(item.startedAt).toLocaleString()}</small></div>) : <span className="muted">No scans yet.</span>}
          {!!displayed?.issues.length && <><strong>Analysis issues</strong>{displayed.issues.slice(0, 30).map((issue, index) => <p key={index}>{issue}</p>)}</>}
        </div>}
      </div>}
    </footer>
    {add && <ProjectDialog close={() => setAdd(false)} submit={openProject} />}
    {remove && <div className="palette-backdrop"><section className="dialog confirm-dialog" role="alertdialog" aria-label="Remove project">
      <strong>Remove {project?.name}?</strong><p>The saved graph, scan history and notes will be removed from SystemAtlas. Source files stay on disk.</p>
      <div className="dialog-actions"><button className="button" onClick={() => setRemove(false)}>Cancel</button><button className="button danger" onClick={() => run(forget)}>Remove project</button></div>
    </section></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);

