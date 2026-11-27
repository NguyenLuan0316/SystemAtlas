import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Folder, FolderOpen, X } from 'lucide-react';
import { api } from './model';
import type { FolderBrowser } from './model';

export function ProjectDialog({ close, submit }: { close: () => void; submit: (root: string, name: string) => Promise<void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [browser, setBrowser] = useState<FolderBrowser>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);

  async function browse(folder: string) {
    setError('');
    try {
      setBrowser(await api<FolderBrowser>('/folders?' + new URLSearchParams({ path: folder })));
    } catch (error) {
      setError((error as Error).message);
    }
  }

  return <dialog ref={ref} className="dialog" onCancel={close}>
    <form onSubmit={event => {
      event.preventDefault();
      setPending(true);
      setError('');
      void submit(path.trim(), name.trim()).catch((failure: Error) => { setError(failure.message); setPending(false); });
    }}>
      <div className="dialog-title"><FolderOpen size={18} /><strong>Open source folder</strong>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={close}><X size={16} /></button></div>
      <label>Source folder</label>
      <div className="form-row"><input aria-label="Source folder" value={path} onChange={event => setPath(event.target.value)} required placeholder="D:\\Projects\\MyApplication" autoFocus />
        <button type="button" className="button" onClick={() => void browse(path)}>Browse</button></div>
      <label htmlFor="project-name">Project name <span className="muted">optional</span></label>
      <input id="project-name" value={name} onChange={event => setName(event.target.value)} maxLength={100} />
      {browser && <div className="folder-browser">
        <div className="folder-heading"><button className="icon-button" type="button" aria-label="Parent folder" disabled={browser.parent === null} onClick={() => void browse(browser.parent!)}><ArrowLeft size={14} /></button>
          <span title={browser.path}>{browser.path || 'Local drives'}</span>
          <button type="button" className="text-button" disabled={!browser.path} onClick={() => { setPath(browser.path); setBrowser(undefined); }}>Use folder</button></div>
        <div className="folder-list">{browser.folders.map(folder => <button type="button" className="tree-row" key={folder.path} onClick={() => void browse(folder.path)}><Folder size={15} />{folder.name}</button>)}</div>
      </div>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="dialog-actions"><button className="button" type="button" onClick={close}>Cancel</button><button type="submit" className="button primary" disabled={!path.trim() || pending}>{pending ? 'Opening…' : 'Open and scan'}</button></div>
    </form>
  </dialog>;
}

