import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze } from './lib/analyzer';
import { DEMO_FILES, DEMO_NAME } from './data/demo';
import type { Issue, Severity, SourceFile } from './lib/types';
import Flowchart from './components/Flowchart';

type Tab = 'overview' | 'architecture' | 'issues' | 'files';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'issues', label: 'Issue radar' },
  { id: 'files', label: 'Files' },
];

const SEV_LABEL: Record<Severity, string> = { error: 'Bug', warning: 'Risk', smell: 'Smell' };
const SEV_TEXT: Record<Severity, string> = { error: 'Breaks at runtime', warning: 'Security or stability risk', smell: 'Clean-up' };

const CAT_LABEL: Record<string, string> = {
  frontend: 'Front end',
  backend: 'Back end',
  database: 'Database',
  auth: 'Auth',
  ai: 'AI / ML',
  payments: 'Payments',
  email: 'Email',
  realtime: 'Realtime',
  styling: 'Styling',
  testing: 'Testing',
  tooling: 'Tooling',
  library: 'Libraries',
};

const ACCEPT = /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|php|java|cs|html|css|scss|json|md|yml|yaml|toml|sql|sh|txt|env)$|(^|\/)(dockerfile|makefile|procfile|docker-compose\.ya?ml)$/i;

function acceptsFile(f: File) {
  if (f.size > 400_000) return false;
  return ACCEPT.test(f.name) || f.name.toLowerCase() === 'dockerfile';
}

export default function App() {
  const [files, setFiles] = useState<SourceFile[]>(DEMO_FILES);
  const [projectName, setProjectName] = useState(DEMO_NAME);
  const [tab, setTab] = useState<Tab>('overview');
  const [scanning, setScanning] = useState(true);
  const [toast, setToast] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [note, setNote] = useState('');
  const [selectedNode, setSelectedNode] = useState<string | null>('server');
  const [openFile, setOpenFile] = useState<string | null>('src/App.tsx');
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | Severity>('all');
  const [fileQuery, setFileQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [fixedTotal, setFixedTotal] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(() => analyze(files), [files]);

  const sevCount = useMemo(
    () =>
      analysis.issues.reduce(
        (acc, i) => {
          acc[i.severity] += 1;
          return acc;
        },
        { error: 0, warning: 0, smell: 0 },
      ),
    [analysis],
  );

  useEffect(() => {
    setScanning(true);
    const t = setTimeout(() => setScanning(false), 520);
    return () => clearTimeout(t);
  }, [files]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (files.length && !files.some((f) => f.path === openFile)) {
      setOpenFile(files[0]?.path ?? null);
      setActiveLine(null);
    }
  }, [files, openFile]);

  const showToast = (msg: string) => setToast(msg);

  const resetView = (next: SourceFile[], name: string) => {
    setFiles(next);
    setProjectName(name);
    setSelectedNode(null);
    setActiveLine(null);
    setFixedTotal(0);
    setFilter('all');
    setNote('');
    setTab('overview');
  };

  const addFiles = async (list: FileList | File[]) => {
    const arr = Array.from(list).filter(acceptsFile).slice(0, 80);
    if (!arr.length) {
      setNote('No readable source files. Use .js, .ts, .py, .go, .json, .md and similar.');
      return;
    }
    const loaded: SourceFile[] = [];
    for (const f of arr) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
      loaded.push({ path: rel && rel.length ? rel : f.name, content: await f.text() });
    }
    const name = loaded.length === 1 ? loaded[0].path.split('/').pop()! : loaded[0].path.split('/')[0] || 'Uploaded project';
    resetView(loaded, name);
    showToast(`Loaded ${loaded.length} file${loaded.length === 1 ? '' : 's'}. Scan complete.`);
  };

  const importRepo = async () => {
    setNote('');
    const m = /github\.com\/([^/\s]+)\/([^/#?\s]+)/i.exec(repoUrl);
    if (!m) {
      setNote('Paste a full GitHub link, for example https://github.com/owner/repo');
      return;
    }
    const [, owner, repoRaw] = m;
    const repo = repoRaw.replace(/\.git$/, '');
    setImporting(true);
    try {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`);
      if (!res.ok) throw new Error(`GitHub answered ${res.status}. Private repos need a token.`);
      const data = (await res.json()) as { tree?: { path: string; type: string; size?: number }[] };
      const blobs = (data.tree ?? [])
        .filter(
          (t) =>
            t.type === 'blob' &&
            !/(^|\/)(node_modules|dist|build|\.git|vendor|__pycache__|\.next)\//.test(t.path) &&
            /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|rb|php|java|cs|html|css|scss|json|md|yml|yaml|toml|sql|sh|txt)$/i.test(
              t.path,
            ) &&
            (t.size ?? 0) < 120_000,
        )
        .slice(0, 45);
      if (!blobs.length) throw new Error('No readable source files in that repo.');
      const loaded: SourceFile[] = [];
      for (const b of blobs) {
        const raw = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${b.path}`);
        if (raw.ok) loaded.push({ path: b.path, content: await raw.text() });
      }
      resetView(loaded, repo);
      showToast(`Imported ${loaded.length} files from ${owner}/${repo}.`);
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const patchFiles = (source: SourceFile[], issue: Issue): { files: SourceFile[]; changed: boolean } => {
    if (!issue.patch) return { files: source, changed: false };
    let changed = false;
    const next = source.map((f) => {
      if (f.path !== issue.path) return f;
      const lines = f.content.split('\n');
      if (issue.line < 1 || issue.line > lines.length) return f;
      if (lines[issue.line - 1] === issue.patch!.text) return f;
      const copy = [...lines];
      copy[issue.line - 1] = issue.patch!.text;
      changed = true;
      return { ...f, content: copy.join('\n') };
    });
    return { files: changed ? next : source, changed };
  };

  const applyFix = (issue: Issue) => {
    const { files: next, changed } = patchFiles(files, issue);
    if (!changed) {
      showToast('Nothing to change on that line.');
      return;
    }
    setFiles(next);
    setFixedTotal((n) => n + 1);
    showToast('Fix applied. The file was scanned again.');
  };

  const applyAllSafe = () => {
    let current = files;
    let applied = 0;
    for (const issue of analysis.issues) {
      if (!issue.patch) continue;
      const res = patchFiles(current, issue);
      if (res.changed) {
        current = res.files;
        applied += 1;
      }
    }
    if (!applied) {
      showToast('No auto-fixable issues remain.');
      return;
    }
    setFiles(current);
    setFixedTotal((n) => n + applied);
    showToast(`Applied ${applied} safe fix${applied === 1 ? '' : 'es'}. Re-scanned.`);
  };

  const copyText = async (text: string, label = 'Copied to clipboard.') => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      showToast('Copy failed. Select the text and copy it manually.');
    }
  };

  const loadDemo = () => resetView(DEMO_FILES, DEMO_NAME);

  const openSource = (path: string, line: number | null) => {
    setOpenFile(path);
    setActiveLine(line);
    setTab('files');
  };

  const issueLinesByPath = useMemo(() => {
    const map = new Map<string, Map<number, Severity>>();
    for (const i of analysis.issues) {
      const fileMap = map.get(i.path) ?? new Map<number, Severity>();
      if (!fileMap.has(i.line)) fileMap.set(i.line, i.severity);
      map.set(i.path, fileMap);
    }
    return map;
  }, [analysis]);

  const currentFile = files.find((f) => f.path === openFile) ?? files[0] ?? null;
  const filteredIssues = filter === 'all' ? analysis.issues : analysis.issues.filter((i) => i.severity === filter);
  const autoFixable = analysis.issues.filter((i) => i.patch).length;
  const topLanguage = analysis.languages[0]?.name ?? 'unknown';
  const langTotal = analysis.languages.reduce((n, l) => n + l.lines, 0);
  const node = analysis.nodes.find((n) => n.id === selectedNode) ?? null;
  const fileList = files
    .filter((f) => !fileQuery || f.path.toLowerCase().includes(fileQuery.toLowerCase()))
    .slice()
    .sort((a, b) => a.path.localeCompare(b.path));

  const exts = new Set(files.map((f) => (f.path.includes('.') ? f.path.split('.').pop()!.toLowerCase() : '')));

  return (
    <div className={`app-shell accent-${tab}`}>
      <div className="aurora" aria-hidden="true"><span /><span /><span /><span /></div>
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">CA</span>
          <div>
            <div className="brand-name">CodeAtlas</div>
            <div className="brand-tag">Read code. See the map.</div>
          </div>
        </div>

        <div
          className={`dropzone${dragging ? ' dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
          }}
        >
          <span className="drop-icon">↑</span>
          <strong>Drop files or a folder</strong>
          <span className="drop-hint">or click to browse · 80 files max</span>
          <span className="drop-exts">.js .ts .tsx .py .go .json .md .sql .yml</span>
          <button
            type="button"
            className="folder-link"
            onClick={(e) => {
              e.stopPropagation();
              folderRef.current?.click();
            }}
          >
            pick a folder instead
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={folderRef}
            type="file"
            hidden
            {...({ webkitdirectory: '' } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>

        <div className="side-block">
          <label className="side-label" htmlFor="repo">Import from GitHub</label>
          <div className="repo-row">
            <input
              id="repo"
              className="input"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="github.com/owner/repo"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void importRepo();
              }}
            />
            <button className="btn ghost" onClick={() => void importRepo()} disabled={importing}>
              {importing ? '…' : 'Go'}
            </button>
          </div>
          <p className="side-note">Uses the public GitHub API. Private repos need your own token.</p>
        </div>

        {note && <p className="side-note warn">{note}</p>}

        <div className="side-actions">
          <button className="btn primary" onClick={loadDemo}>Load demo project</button>
          {files.length > 0 && (
            <button
              className="btn ghost"
              onClick={() => {
                setFiles([]);
                setProjectName('');
                setToast('Workspace cleared.');
              }}
            >
              Clear
            </button>
          )}
        </div>

        <div className="side-block grow">
          <div className="side-label-row">
            <span className="side-label">Loaded files</span>
            <span className="pill">{files.length}</span>
          </div>
          <ul className="mini-files">
            {files.slice(0, 40).map((f) => (
              <li key={f.path}>
                <button
                  onClick={() => openSource(f.path, null)}
                  className={f.path === openFile ? 'active' : ''}
                  title={f.path}
                >
                  <span className={`file-dot ext-${(f.path.split('.').pop() ?? '').toLowerCase()}`} />
                  <span className="mini-path">{f.path}</span>
                </button>
              </li>
            ))}
          </ul>
          {files.length > 40 && <p className="side-note">+{files.length - 40} more</p>}
        </div>

        <p className="side-foot">
          Rule engine v1 runs in your browser. No file is uploaded.
        </p>
      </aside>

      <div className="content">
        <header className="topbar">
          <div className="topbar-left">
            <div className="crumbs">
              <span className="crumb-dot" />
              {files.length ? projectName || 'Untitled project' : 'New scan'}
            </div>
            <div className="topbar-meta">
              {scanning ? (
                <span className="scan-pill scanning"><span className="scan-dot" /> scanning</span>
              ) : (
                <span className="scan-pill"><span className="scan-dot ok" /> scan ready</span>
              )}
              <span className="meta-item">{analysis.files} files</span>
              <span className="meta-item">{analysis.lines.toLocaleString()} lines</span>
              <span className="meta-item">{topLanguage}</span>
            </div>
          </div>
          <div className="topbar-right">
            <span className={`count-chip${sevCount.error ? ' hot' : ''}`}>{sevCount.error} errors</span>
            <span className={`count-chip${sevCount.warning ? ' warm' : ''}`}>{sevCount.warning} warnings</span>
            {fixedTotal > 0 && <span className="count-chip fixed">{fixedTotal} fixed</span>}
          </div>
        </header>

        <nav className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? 'tab active' : 'tab'}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === 'issues' && analysis.issues.length > 0 && <span className="tab-badge">{analysis.issues.length}</span>}
            </button>
          ))}
        </nav>

        <main className="main">
          {!files.length && (
            <section className="empty-hero">
              <h1>See a codebase before you run it</h1>
              <p>
                Drop your project in. CodeAtlas reads the files, draws the architecture, lists the languages,
                libraries and runtime, then shows the errors with the exact line and a fix.
              </p>
              <div className="empty-grid">
                <div className="empty-card"><span>🗺</span><strong>Architecture map</strong><p>Entry, client, server, data and services as one flow.</p></div>
                <div className="empty-card"><span>🧬</span><strong>Stack census</strong><p>Languages, frameworks, libraries, tools and env vars.</p></div>
                <div className="empty-card"><span>🛠</span><strong>Error radar</strong><p>Pull the bad line and apply the fix in one click.</p></div>
              </div>
              <button className="btn primary" onClick={loadDemo}>Open the demo project</button>
            </section>
          )}

          {files.length > 0 && tab === 'overview' && (
            <div className="stack">
              <section className="panel pipeline-panel">
                <div className="panel-head">
                  <h2>Scan pipeline</h2>
                  <span className="panel-sub">how your files become a map</span>
                </div>
                <div className="pipeline">
                  {[
                    ['01', 'Parse', 'Read every file and keep the lines'],
                    ['02', 'Detect', 'Languages, libraries, runtime, env'],
                    ['03', 'Map', 'Link entry, client, server and data'],
                    ['04', 'Audit', 'Rules find bugs, risks and smells'],
                  ].map(([n, title, sub], i, all) => (
                    <div className={`pipe-step p${i + 1}`} key={n}>
                      <span className="pipe-num">{n}</span>
                      <div>
                        <strong>{title}</strong>
                        <p>{sub}</p>
                      </div>
                      {i < all.length - 1 && <span className="pipe-arrow">→</span>}
                    </div>
                  ))}
                </div>
              </section>

              <section className="stat-grid">
                <div className="stat-card c1">
                  <span className="stat-label">Files read</span>
                  <span className="stat-value">{analysis.files}</span>
                  <span className="stat-sub">{exts.size} file types</span>
                </div>
                <div className="stat-card c2">
                  <span className="stat-label">Lines of code</span>
                  <span className="stat-value">{analysis.lines.toLocaleString()}</span>
                  <span className="stat-sub">walked line by line</span>
                </div>
                <div className="stat-card c3">
                  <span className="stat-label">Stack detected</span>
                  <span className="stat-value">{analysis.libraries.length}</span>
                  <span className="stat-sub">libraries and tools</span>
                </div>
                <div className="stat-card c4">
                  <span className="stat-label">Languages</span>
                  <span className="stat-value">{analysis.languages.length}</span>
                  <span className="stat-sub">{analysis.languages.slice(0, 3).map((l) => l.name).join(' · ')}</span>
                </div>
                <div className="stat-card c5">
                  <span className="stat-label">Issues found</span>
                  <span className="stat-value">{analysis.issues.length}</span>
                  <span className="stat-sub">{sevCount.error} errors · {autoFixable} auto-fixable</span>
                </div>
              </section>

              <div className="two-col">
                <section className="panel">
                  <div className="panel-head">
                    <h2>Language mix</h2>
                    <span className="panel-sub">by non-empty lines</span>
                  </div>
                  <div className="lang-wrap">
                    <Donut languages={analysis.languages} />
                    <ul className="lang-list">
                      {analysis.languages.slice(0, 7).map((l) => (
                        <li key={l.name}>
                          <span className="swatch" style={{ background: l.color }} />
                          <span className="lang-name">{l.name}</span>
                          <span className="lang-meta">{l.files} files · {l.lines.toLocaleString()}</span>
                          <span className="lang-pct">{Math.round((l.lines / Math.max(langTotal, 1)) * 100)}%</span>
                        </li>
                      ))}
                      {!analysis.languages.length && <li className="muted">No known languages.</li>}
                    </ul>
                  </div>
                </section>

                <section className="panel">
                  <div className="panel-head">
                    <h2>Runtime &amp; toolchain</h2>
                    <span className="panel-sub">what the project needs to run</span>
                  </div>
                  <div className="runtime-grid">
                    {analysis.runtime.map((r) => (
                      <div className={`runtime-card tone-${r.tone}`} key={r.label}>
                        <span className="runtime-icon">{r.icon}</span>
                        <div>
                          <span className="runtime-label">{r.label}</span>
                          <span className="runtime-value">{r.value}</span>
                        </div>
                      </div>
                    ))}
                    {!analysis.runtime.length && <p className="muted">No runtime details found yet.</p>}
                  </div>
                </section>
              </div>

              <section className="panel">
                <div className="panel-head">
                  <h2>Architecture at a glance</h2>
                  <button className="link-btn" onClick={() => setTab('architecture')}>Open full map →</button>
                </div>
                <div className="chain">
                  {analysis.nodes.map((n, i) => (
                    <div className="chain-item" key={n.id}>
                      <button
                        className={`chain-node kind-${n.kind}`}
                        onClick={() => {
                          setSelectedNode(n.id);
                          setTab('architecture');
                        }}
                      >
                        <span className="chain-label">{n.label}</span>
                        <span className="chain-sub">{n.detail}</span>
                      </button>
                      {i < analysis.nodes.length - 1 &&
                        (analysis.edges.some((e) => e.from === n.id && e.to === analysis.nodes[i + 1].id) ? (
                          <span className="chain-arrow">→</span>
                        ) : (
                          <span className="chain-arrow branch">↳</span>
                        ))}
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>Top issues</h2>
                  <button className="link-btn" onClick={() => setTab('issues')}>All issues →</button>
                </div>
                <div className="mini-issues">
                  {analysis.issues.slice(0, 3).map((i) => (
                    <button className="mini-issue" key={i.id} onClick={() => openSource(i.path, i.line)}>
                      <span className={`sev sev-${i.severity}`}>{SEV_LABEL[i.severity]}</span>
                      <span className="mini-title">{i.title}</span>
                      <code className="mini-loc">{i.path}:{i.line}</code>
                    </button>
                  ))}
                  {!analysis.issues.length && <p className="muted">No issues found by the v1 rule engine.</p>}
                </div>
              </section>
            </div>
          )}

          {files.length > 0 && tab === 'architecture' && (
            <div className="stack">
              <section className="panel">
                <div className="panel-head">
                  <h2>Architecture map</h2>
                  <span className="panel-sub">click a card to read its files</span>
                </div>
                <Flowchart
                  nodes={analysis.nodes}
                  edges={analysis.edges}
                  selected={selectedNode}
                  onSelect={(id) => setSelectedNode((cur) => (cur === id ? null : id))}
                />
                <div className="legend">
                  {(['entry', 'client', 'server', 'data', 'external'] as const).map((k) => (
                    <span className="legend-item" key={k}>
                      <span className={`legend-dot k-${k}`} />
                      {k === 'external' ? 'external services' : k}
                    </span>
                  ))}
                  <span className="legend-note">Arrow = data or control moves this way</span>
                </div>
                {node && (
                  <div className={`node-info kind-${node.kind}`}>
                    <div className="node-info-head">
                      <strong>{node.label}</strong>
                      <span className="pill">{node.files.length} files</span>
                    </div>
                    <p>{node.detail}</p>
                    {node.files.length > 0 ? (
                      <ul className="file-links">
                        {node.files.slice(0, 8).map((p) => (
                          <li key={p}>
                            <button onClick={() => openSource(p, null)}>{p}</button>
                          </li>
                        ))}
                        {node.files.length > 8 && <li className="muted">+{node.files.length - 8} more</li>}
                      </ul>
                    ) : (
                      <p className="muted">Called through a library. No file of its own.</p>
                    )}
                  </div>
                )}
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>Detected stack</h2>
                  <span className="panel-sub">{analysis.libraries.length} libraries and tools</span>
                </div>
                <div className="chips">
                  {analysis.libraries.map((l) => (
                    <span className={`chip cat-${l.category}`} key={l.name} title={l.evidence}>
                      <span className="chip-cat">{CAT_LABEL[l.category] ?? l.category}</span>
                      {l.name}
                    </span>
                  ))}
                  {!analysis.libraries.length && <p className="muted">No known libraries.</p>}
                </div>
                <p className="panel-note">Hover a chip to see the line that proved it.</p>
              </section>
            </div>
          )}

          {files.length > 0 && tab === 'issues' && (
            <div className="stack">
              <section className="panel">
                <div className="panel-head">
                  <h2>Issue radar</h2>
                  <span className="panel-sub">
                    {analysis.issues.length} found · {autoFixable} can be fixed for you
                  </span>
                </div>
                <div className="issue-toolbar">
                  {(['all', 'error', 'warning', 'smell'] as const).map((f) => (
                    <button
                      key={f}
                      className={`filter${filter === f ? ' active' : ''}`}
                      onClick={() => setFilter(f)}
                    >
                      {f === 'all' ? 'All' : f === 'error' ? 'Bugs' : f === 'warning' ? 'Risks' : 'Smells'}
                      <span>{f === 'all' ? analysis.issues.length : sevCount[f]}</span>
                    </button>
                  ))}
                  <button className="btn small primary fixall" onClick={applyAllSafe} disabled={!autoFixable}>
                    Fix {autoFixable} safe issue{autoFixable === 1 ? '' : 's'}
                  </button>
                </div>

                <div className="issue-list">
                  {filteredIssues.map((i) => (
                    <article className={`issue-card s-${i.severity}`} key={i.id}>
                      <div className="issue-top">
                        <span className={`sev sev-${i.severity}`}>{SEV_LABEL[i.severity]}</span>
                        <span className="issue-title">{i.title}</span>
                        <button className="issue-loc" onClick={() => openSource(i.path, i.line)}>
                          {i.path}:{i.line}
                        </button>
                      </div>
                      <pre className="snippet">{i.snippet || '(empty line)'}</pre>
                      <div className="issue-explain">
                        <div>
                          <span className="explain-label">Why it breaks</span>
                          <p>{i.why}</p>
                        </div>
                        <div>
                          <span className="explain-label">Fix</span>
                          <p>{i.fix}</p>
                        </div>
                      </div>
                      <div className="issue-actions">
                        {i.patch && (
                          <button className="btn small primary" onClick={() => applyFix(i)}>Pull &amp; fix line</button>
                        )}
                        <button className="btn small ghost" onClick={() => void copyText(i.fix, 'Fix copied.')}>
                          Copy fix
                        </button>
                        <button className="btn small ghost" onClick={() => openSource(i.path, i.line)}>
                          Show line
                        </button>
                        <span className={`sev-note s-${i.severity}`}>{SEV_TEXT[i.severity]}</span>
                      </div>
                    </article>
                  ))}
                  {!filteredIssues.length && (
                    <div className="empty-note">
                      <strong>No issues in this filter.</strong>
                      <p>That is good news. Try another filter, or load the demo to see the rules at work.</p>
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}

          {files.length > 0 && tab === 'files' && (
            <div className="files-grid">
              <section className="panel file-panel">
                <div className="panel-head">
                  <h2>Files</h2>
                  <span className="panel-sub">{files.length}</span>
                </div>
                <input
                  className="input file-search"
                  value={fileQuery}
                  onChange={(e) => setFileQuery(e.target.value)}
                  placeholder="Filter by path…"
                />
                <ul className="file-list">
                  {fileList.map((f) => {
                    const n = issueLinesByPath.get(f.path)?.size ?? 0;
                    return (
                      <li key={f.path}>
                        <button
                          className={f.path === currentFile?.path ? 'active' : ''}
                          onClick={() => {
                            setOpenFile(f.path);
                            setActiveLine(null);
                          }}
                        >
                          <span className="file-name">{f.path.split('/').pop()}</span>
                          <span className="file-dir">{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '.'}</span>
                          {n > 0 && <span className="file-issues">{n}</span>}
                        </button>
                      </li>
                    );
                  })}
                  {!fileList.length && <li className="muted">No file matches that filter.</li>}
                </ul>
              </section>

              <section className="panel code-panel">
                <div className="panel-head">
                  <div>
                    <h2 className="code-title">{currentFile?.path ?? 'No file'}</h2>
                    <span className="panel-sub">
                      {currentFile ? `${currentFile.content.split('\n').length} lines` : ''}
                      {currentFile && (issueLinesByPath.get(currentFile.path)?.size ?? 0) > 0
                        ? ` · ${issueLinesByPath.get(currentFile.path)!.size} flagged lines`
                        : ''}
                    </span>
                  </div>
                  {currentFile && (
                    <button className="btn small ghost" onClick={() => void copyText(currentFile.content, 'File copied.')}>
                      Copy file
                    </button>
                  )}
                </div>
                {currentFile && (
                  <CodeView
                    content={currentFile.content}
                    marks={issueLinesByPath.get(currentFile.path) ?? new Map()}
                    activeLine={activeLine}
                  />
                )}
              </section>
            </div>
          )}
        </main>
      </div>

      <div className={`toast${toast ? ' show' : ''}`} role="status">{toast}</div>
    </div>
  );
}

function Donut({ languages }: { languages: { name: string; color: string; lines: number }[] }) {
  const R = 54;
  const C = 2 * Math.PI * R;
  const total = Math.max(languages.reduce((n, l) => n + l.lines, 0), 1);
  let acc = 0;
  return (
    <svg viewBox="0 0 150 150" className="donut" role="img" aria-label="Language shares">
      <circle cx="75" cy="75" r={R} fill="none" stroke="#1b2537" strokeWidth="16" />
      {languages.slice(0, 8).map((l) => {
        const dash = Math.max((l.lines / total) * C, 1.5);
        const offset = -acc;
        acc += dash;
        return (
          <circle
            key={l.name}
            cx="75"
            cy="75"
            r={R}
            fill="none"
            stroke={l.color}
            strokeWidth="16"
            strokeDasharray={`${dash} ${C - dash}`}
            strokeDashoffset={offset}
            transform="rotate(-90 75 75)"
          />
        );
      })}
      <text x="75" y="72" textAnchor="middle" className="donut-num">{languages.length}</text>
      <text x="75" y="90" textAnchor="middle" className="donut-label">languages</text>
    </svg>
  );
}

function CodeView({
  content,
  marks,
  activeLine,
}: {
  content: string;
  marks: Map<number, Severity>;
  activeLine: number | null;
}) {
  const lines = content.split('\n').slice(0, 500);
  return (
    <div className="code">
      {lines.map((line, i) => {
        const no = i + 1;
        const mark = marks.get(no);
        return (
          <div
            className={`code-line${mark ? ' has-' + mark : ''}${activeLine === no ? ' active' : ''}`}
            key={no}
          >
            <span className="ln">{no}</span>
            <span className="code-text">{line || ' '}</span>
          </div>
        );
      })}
      {content.split('\n').length > 500 && <div className="code-more">Preview stops at 500 lines.</div>}
    </div>
  );
}
