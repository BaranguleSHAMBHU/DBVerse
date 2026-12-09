import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  LayoutDashboard,
  Menu,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Table2,
  Terminal,
  Unplug,
  X,
} from 'lucide-react';
import './style.css';
type Row = Record<string, string | null>;
type Table = {
  name: string;
  columns: { name: string; type: string; nullable: boolean; default: string | null }[];
  primaryKey: string[];
  constraints: string[];
  rows: Row[];
};
type Change = {
  kind: 'INSERT' | 'UPDATE' | 'DELETE' | 'SCHEMA';
  table: string;
  key: string;
  before: unknown;
  after: unknown;
  fields: string[];
};
type Commit = {
  id: string;
  parent_id: string | null;
  message: string;
  author: string;
  created_at: string;
  summary: Record<string, number>;
};
type Branch = { name: string; database_name: string; head_id: string | null; created_at: string };
type Integrity = { checked: number; valid: boolean; failures: string[] };
type Workspace = {
  branch: string;
  branches: Branch[];
  branchEnabled: boolean;
  dirty: boolean;
  versions: Commit[];
  project: { name: string; host: string; schema: string };
  snapshot: { tables: Table[] };
  commits: Commit[];
  changes: Change[];
  baseline: boolean;
};
const pages = [
  { name: 'Overview', icon: LayoutDashboard, desc: 'Your database, versioned.' },
  { name: 'Explorer', icon: Table2, desc: 'Inspect tables, columns and live records.' },
  { name: 'Changes', icon: Activity, desc: 'Review uncommitted changes to your database.' },
  {
    name: 'Commits',
    icon: GitCommitHorizontal,
    desc: 'A permanent record of your database evolution.',
  },
  { name: 'Compare', icon: GitCompare, desc: 'See exactly what changed between two versions.' },
  { name: 'Branches', icon: GitBranch, desc: 'Independent development paths.' },
  { name: 'Connections', icon: Database, desc: 'Connect and manage your database workspace.' },
] as const;
type Page = (typeof pages)[number]['name'];
async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(
    '/api' + path,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
  );
  const data = await r
    .json()
    .catch(() => ({ error: 'API unavailable. Start the backend and PostgreSQL.' }));
  if (!r.ok) throw new Error(data.error ?? 'Request failed');
  return data as T;
}
const fmt = (v: unknown) =>
  v === null
    ? 'NULL'
    : v === undefined
      ? '—'
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
const date = (s: string) => new Date(s).toLocaleString();
function App() {
  const [page, setPage] = useState<Page>('Overview'),
    [w, setW] = useState<Workspace | null>(null),
    [online, setOnline] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [mobile, setMobile] = useState(false),
    [selected, setSelected] = useState(''),
    [tab, setTab] = useState('Data'),
    [filter, setFilter] = useState('All'),
    [commitOpen, setCommitOpen] = useState(false),
    [message, setMessage] = useState(''),
    [author, setAuthor] = useState('Developer'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [comp, setComp] = useState<Change[] | null>(null),
    [branchName, setBranchName] = useState(''),
    [integrity, setIntegrity] = useState<Integrity | null>(null),
    [form, setForm] = useState({
      host: '127.0.0.1',
      port: '5434',
      database: 'shop_demo',
      user: 'demo',
      password: '',
      schema: 'public',
    });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => {
    const data = await api<Workspace>('/workspace');
    setW(data);
    setIntegrity(null);
    setOnline(true);
    setSelected((old) =>
      data.snapshot.tables.some((t) => t.name === old) ? old : (data.snapshot.tables[0]?.name ?? '')
    );
  };
  useEffect(() => {
    api<{ ok: boolean; project: unknown }>('/health')
      .then(async (x) => {
        setOnline(true);
        if (x.project) await refresh();
      })
      .catch(() => setOnline(false));
  }, []);
  const go = (p: Page) => {
    setPage(p);
    setMobile(false);
    setFilter('All');
    setError('');
  };
  const connect = (demo: boolean) =>
    run(async () => {
      await api('/connect', demo ? { demo: true } : form);
      setW(null);
      setComp(null);
      setFrom('');
      setTo('');
      await refresh();
      setForm((f) => ({ ...f, password: '' }));
      setNotice('Database connected successfully.');
      go('Overview');
    });
  const commits = w?.commits ?? [],
    versions = w?.versions ?? [],
    tables = w?.snapshot.tables ?? [],
    changes = w?.changes ?? [],
    current = tables.find((t) => t.name === selected);
  const counts = (kind: string) => changes.filter((c) => c.kind === kind).length;
  const newCommit = () => {
    setMessage(w?.baseline ? '' : 'Initial database baseline');
    setCommitOpen(true);
  };
  function Changes({ items }: { items: Change[] }) {
    return (
      <div className="change-list">
        {items.length === 0 ? (
          <div className="empty">
            <Check size={27} />
            <h3>No differences</h3>
            <p>The selected database states are identical within the supported scope.</p>
          </div>
        ) : (
          items.map((c, i) => (
            <details className="change" key={`${c.table}-${c.key}-${i}`}>
              <summary>
                <span className={'change-tag ' + c.kind.toLowerCase()}>{c.kind}</span>
                <b>{c.table}</b>
                <code>{c.key}</code>
                <span className="muted field-label">{c.fields.join(', ')}</span>
                <ChevronDown size={16} />
              </summary>
              <div className="diff-pair">
                <div>
                  <span className="diff-heading removed">Before</span>
                  <pre>{JSON.stringify(c.before, null, 2)}</pre>
                </div>
                <div>
                  <span className="diff-heading added">After</span>
                  <pre>{JSON.stringify(c.after, null, 2)}</pre>
                </div>
              </div>
            </details>
          ))
        )}
      </div>
    );
  }
  function History({ compact = false }: { compact?: boolean }) {
    return (
      <div>
        {commits.length ? (
          commits.slice(0, compact ? 4 : undefined).map((c) => (
            <div className="commit-row" key={c.id}>
              <div className="commit-symbol">
                <GitCommitHorizontal size={19} />
              </div>
              <div className="grow">
                <b>{c.message}</b>
                <div className="muted small">
                  {c.author} · {date(c.created_at)}
                </div>
              </div>
              <code>{c.id.slice(0, 8)}</code>
              <span className="small muted">
                {Object.values(c.summary).reduce((a, b) => a + b, 0)} changes
              </span>
            </div>
          ))
        ) : (
          <div className="empty">
            <GitCommitHorizontal size={28} />
            <h3>No commits yet</h3>
            <p>Create your first baseline to start tracking versions.</p>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="app">
      <aside className={'sidebar ' + (mobile ? 'open' : '')}>
        <a
          className="brand"
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            go('Overview');
          }}
        >
          <div className="logo">
            <Database size={21} strokeWidth={2.1} />
            <span />
          </div>
          <span>
            db<span className="brand-accent">verse</span>
            <small>WORKSPACE</small>
          </span>
        </a>
        <div className="workspace-label">
          <div className="workspace-icon">
            <Database size={16} />
          </div>
          <div className="grow">
            <b>{w?.project.name ?? 'Local workspace'}</b>
            <small>{w ? 'PostgreSQL' : 'No database connected'}</small>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        {pages.slice(0, 6).map((p) => (
          <button
            key={p.name}
            className={'nav ' + (page === p.name ? 'active' : '')}
            onClick={() => go(p.name)}
          >
            <p.icon size={18} />
            {p.name}
            {p.name === 'Changes' && changes.length > 0 && (
              <span className="nav-count">{changes.length}</span>
            )}
          </button>
        ))}
        <div className="nav-label lower">MANAGE</div>
        <button
          className={'nav ' + (page === 'Connections' ? 'active' : '')}
          onClick={() => go('Connections')}
        >
          <Settings2 size={18} />
          Connections
        </button>
        <div className="side-bottom">
          <div className="local-badge">
            <ShieldCheck size={16} />
            <div>
              <b>Local environment</b>
              <small>Private development build</small>
            </div>
          </div>
          <div className="profile">
            <div className="avatar">DV</div>
            <div className="grow">
              <b>Developer</b>
              <small>DBVerse workspace</small>
            </div>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <button
            className="icon-button mobile-toggle"
            onClick={() => setMobile(!mobile)}
            aria-label="Menu"
          >
            <Menu size={20} />
          </button>
          <span className="breadcrumb">
            Workspace <ChevronRight size={14} /> <b>{page}</b>
          </span>
          <div className="header-right">
            <span className={'status ' + (w ? 'connected' : '')}>
              <i />
              {w ? 'Connected' : online ? 'Ready to connect' : 'API offline'}
            </span>
            <div className="branch-pill">
              <GitBranch size={15} />
              {w?.branch ?? 'main'}
            </div>
            <button
              className="icon-button"
              title="Refresh"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (w) await refresh();
                  else {
                    await api('/health');
                    setOnline(true);
                  }
                })
              }
            >
              <RefreshCw size={17} />
            </button>
          </div>
        </header>
        <div className="content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">DATABASE VERSION CONTROL</div>
              <h1>{page === 'Overview' ? 'Workspace overview' : page}</h1>
              <p>{pages.find((p) => p.name === page)?.desc}</p>
            </div>
            <button
              className="primary"
              disabled={busy}
              onClick={() => (w ? newCommit() : go('Connections'))}
            >
              <Plus size={17} />
              {w ? 'New commit' : 'Connect database'}
            </button>
          </div>
          {error && (
            <div role="alert" className="alert error">
              {error}
              <button className="icon-button" onClick={() => setError('')} aria-label="Dismiss">
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div role="status" className="alert success">
              {notice}
            </div>
          )}
          {busy && <div className="loading">Working with PostgreSQL…</div>}
          {page === 'Overview' && (
            <>
              <section className="hero">
                <div>
                  <div className="hero-kicker">
                    <span className="hero-dot" /> VERSION CONTROL FOR DATA
                  </div>
                  <h2>
                    Make every database
                    <br />
                    change count.
                  </h2>
                  <p>
                    Track what changed, preserve your history and understand your data with
                    confidence.
                  </p>
                  <button
                    className="hero-btn"
                    disabled={busy}
                    onClick={() => (w ? go('Changes') : connect(true))}
                  >
                    {w ? 'Review changes' : 'Connect sample database'}
                    <ArrowRight size={16} />
                  </button>
                </div>
                <div className="hero-visual" aria-hidden="true">
                  <div className="orbit one" />
                  <div className="orbit two" />
                  <div className="orbit three" />
                  <div className="visual-node n1">
                    <GitCommitHorizontal size={23} />
                  </div>
                  <div className="visual-node n2">
                    <GitBranch size={23} />
                  </div>
                  <div className="visual-node n3">
                    <GitCompare size={23} />
                  </div>
                  <div className="visual-core">
                    <Database size={50} strokeWidth={1.35} />
                  </div>
                </div>
                <span className="hero-footer">
                  {w ? `${w.project.name} / ${w.project.schema}` : 'POSTGRESQL · LOCAL FIRST'}
                </span>
              </section>
              <div className="stats">
                {[
                  {
                    label: 'Tracked tables',
                    value: w ? tables.length : '—',
                    icon: Table2,
                    detail: 'Supported base tables',
                  },
                  {
                    label: 'Total records',
                    value: w ? tables.reduce((s, t) => s + t.rows.length, 0).toLocaleString() : '—',
                    icon: Database,
                    detail: 'Current captured state',
                  },
                  {
                    label: 'Commits',
                    value: w ? commits.length : '—',
                    icon: GitCommitHorizontal,
                    detail: `On ${w?.branch ?? 'main'} branch`,
                  },
                  {
                    label: 'Pending changes',
                    value: w && w.baseline ? changes.length : '—',
                    icon: Activity,
                    detail: w && !w.baseline ? 'Baseline required' : 'Since last commit',
                  },
                ].map((s) => (
                  <div className="panel stat" key={s.label}>
                    <div className="stat-head">
                      {s.label}
                      <s.icon size={17} />
                    </div>
                    <strong>{s.value}</strong>
                    <span>{s.detail}</span>
                  </div>
                ))}
              </div>
              <div className="two-col">
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Recent commits</h3>
                      <p>Latest recorded versions</p>
                    </div>
                    <button className="text-button" onClick={() => go('Commits')}>
                      View history <ArrowUpRight size={15} />
                    </button>
                  </div>
                  <History compact />
                </section>
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Working changes</h3>
                      <p>Compared with the latest commit</p>
                    </div>
                    <button className="text-button" onClick={() => go('Changes')}>
                      Review <ArrowUpRight size={15} />
                    </button>
                  </div>
                  {w?.baseline ? (
                    <div className="change-stats">
                      {(['INSERT', 'UPDATE', 'DELETE', 'SCHEMA'] as const).map((k) => (
                        <div key={k}>
                          <span className={'change-tag ' + k.toLowerCase()}>{k}</span>
                          <b>{counts(k)}</b>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty">
                      <Activity size={28} />
                      <h3>{w ? 'Create a baseline' : 'Connect a database'}</h3>
                      <p>Once a baseline is recorded, changes appear here.</p>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
          {page === 'Connections' && (
            <div className="two-col">
              <section className="panel padded">
                <div className="section-icon">
                  <Database size={22} />
                </div>
                <h2>PostgreSQL connection</h2>
                <p className="muted">
                  Connect a development database using its credentials. Passwords are held in
                  backend memory only.
                </p>
                <form
                  className="connection-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    connect(false);
                  }}
                >
                  {(Object.keys(form) as (keyof typeof form)[]).map((k) => (
                    <label key={k}>
                      {
                        {
                          host: 'Host',
                          port: 'Port',
                          database: 'Database name',
                          user: 'Username',
                          password: 'Password',
                          schema: 'Schema',
                        }[k]
                      }
                      <input
                        required={k !== 'password'}
                        type={k === 'password' ? 'password' : 'text'}
                        value={form[k]}
                        onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                        autoComplete={k === 'password' ? 'new-password' : 'off'}
                      />
                    </label>
                  ))}
                  <button className="primary" disabled={busy}>
                    <Unplug size={17} />
                    Connect database
                  </button>
                </form>
              </section>
              <section className="panel padded">
                <div className="section-icon">
                  <Terminal size={22} />
                </div>
                <h2>Sample workspace</h2>
                <p className="muted">
                  A real PostgreSQL database with customers, products, orders and order items. Start
                  Docker Compose first.
                </p>
                <button className="secondary" disabled={busy} onClick={() => connect(true)}>
                  Connect shop_demo <ArrowRight size={16} />
                </button>
                <hr />
                <h3>Connection status</h3>
                <p className="muted">
                  {w ? `${w.project.name} · ${w.project.host}` : 'No database connected'}
                </p>
                <p className="small muted">
                  Development only. Do not connect production databases.
                </p>
              </section>
            </div>
          )}
          {page === 'Explorer' &&
            (!w ? (
              <Blank go={() => go('Connections')} />
            ) : (
              <div className="explorer">
                <section className="panel table-nav">
                  <div className="panel-heading">
                    <h3>Tables</h3>
                    <span className="muted small">{tables.length}</span>
                  </div>
                  {tables.map((t) => (
                    <button
                      className={selected === t.name ? 'selected' : ''}
                      key={t.name}
                      onClick={() => setSelected(t.name)}
                    >
                      <Table2 size={16} />
                      {t.name}
                      <span>{t.rows.length}</span>
                    </button>
                  ))}
                </section>
                <section className="panel table-content">
                  {current && (
                    <>
                      <div className="panel-heading">
                        <div>
                          <h3>{current.name}</h3>
                          <p>
                            {current.rows.length} records · {current.columns.length} columns
                          </p>
                        </div>
                        <button className="secondary" disabled={busy} onClick={() => run(refresh)}>
                          <RefreshCw size={14} />
                          Refresh
                        </button>
                      </div>
                      <div className="tabs">
                        {['Data', 'Schema', 'Constraints'].map((t) => (
                          <button
                            key={t}
                            className={tab === t ? 'selected' : ''}
                            onClick={() => setTab(t)}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                      <div className="table-scroll">
                        {tab === 'Data' ? (
                          <table>
                            <thead>
                              <tr>
                                {current.columns.map((c) => (
                                  <th key={c.name}>
                                    {c.name}
                                    {current.primaryKey.includes(c.name) && (
                                      <span className="pk">PK</span>
                                    )}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {current.rows.slice(0, 200).map((r, i) => (
                                <tr key={i}>
                                  {current.columns.map((c) => (
                                    <td key={c.name}>{fmt(r[c.name])}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : tab === 'Schema' ? (
                          <table>
                            <thead>
                              <tr>
                                <th>Column</th>
                                <th>Type</th>
                                <th>Nullable</th>
                                <th>Default</th>
                              </tr>
                            </thead>
                            <tbody>
                              {current.columns.map((c) => (
                                <tr key={c.name}>
                                  <td>{c.name}</td>
                                  <td>
                                    <code>{c.type}</code>
                                  </td>
                                  <td>{c.nullable ? 'Yes' : 'No'}</td>
                                  <td>{fmt(c.default)}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        ) : (
                          <div className="padded">
                            {current.constraints.map((c) => (
                              <p key={c}>
                                <code>{c}</code>
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="table-footer">
                        {tab === 'Data'
                          ? `Showing ${Math.min(current.rows.length, 200)} of ${current.rows.length} records`
                          : 'Supported PostgreSQL metadata'}
                      </div>
                    </>
                  )}
                </section>
              </div>
            ))}
          {page === 'Changes' &&
            (!w ? (
              <Blank go={() => go('Connections')} />
            ) : (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Uncommitted changes</h3>
                    <p>Net differences between the baseline and the current capture</p>
                  </div>
                  <button className="secondary" disabled={busy} onClick={() => run(refresh)}>
                    <RefreshCw size={15} />
                    Refresh
                  </button>
                </div>
                {!w.baseline ? (
                  <div className="empty">
                    <GitCommitHorizontal size={30} />
                    <h3>Start with a baseline</h3>
                    <p>Record the current database state before detecting changes.</p>
                    <button className="primary" onClick={newCommit}>
                      Create baseline
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="tabs">
                      {['All', 'INSERT', 'UPDATE', 'DELETE', 'SCHEMA'].map((k) => (
                        <button
                          className={filter === k ? 'selected' : ''}
                          key={k}
                          onClick={() => setFilter(k)}
                        >
                          {k === 'All' ? 'All changes' : k}{' '}
                          <span>{k === 'All' ? changes.length : counts(k)}</span>
                        </button>
                      ))}
                    </div>
                    <Changes items={changes.filter((c) => filter === 'All' || filter === c.kind)} />
                  </>
                )}
              </section>
            ))}
          {page === 'Commits' &&
            (!w ? (
              <Blank go={() => go('Connections')} />
            ) : (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Commit history</h3>
                    <p>Append-only application history · {w.branch}</p>
                  </div>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        setIntegrity(await api<Integrity>('/integrity'));
                      })
                    }
                  >
                    <ShieldCheck size={16} />
                    Verify history
                  </button>
                </div>
                {integrity && (
                  <div className={'integrity-result ' + (integrity.valid ? 'valid' : 'invalid')}>
                    <ShieldCheck size={20} />
                    <div>
                      <b>{integrity.valid ? 'Commit hashes verified' : 'Integrity check failed'}</b>
                      <p>
                        {integrity.checked} commits checked across all branches.{' '}
                        {integrity.valid
                          ? 'No hash or parent-reference mismatches detected.'
                          : integrity.failures.join(', ')}
                      </p>
                    </div>
                  </div>
                )}
                <History />
              </section>
            ))}
          {page === 'Compare' &&
            (!w ? (
              <Blank go={() => go('Connections')} />
            ) : (
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>Compare two commits</h3>
                    <p>Explore data and schema differences.</p>
                  </div>
                  <ArrowLeftRight size={19} />
                </div>
                <form
                  className="compare-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(async () => {
                      const r = await api<{ changes: Change[] }>(
                        `/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
                      );
                      setComp(r.changes);
                    });
                  }}
                >
                  <label>
                    Base version
                    <select
                      required
                      value={from}
                      onChange={(e) => {
                        setFrom(e.target.value);
                        setComp(null);
                      }}
                    >
                      <option value="">Select commit</option>
                      {versions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id.slice(0, 8)} · {c.message}
                        </option>
                      ))}
                    </select>
                  </label>
                  <ArrowRight size={19} />
                  <label>
                    Target version
                    <select
                      required
                      value={to}
                      onChange={(e) => {
                        setTo(e.target.value);
                        setComp(null);
                      }}
                    >
                      <option value="">Select commit</option>
                      {versions.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.id.slice(0, 8)} · {c.message}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="primary" disabled={busy || !from || !to}>
                    Compare
                  </button>
                </form>
                {comp === null ? (
                  <div className="empty">
                    <GitCompare size={30} />
                    <h3>Choose two versions</h3>
                    <p>Create at least two commits to explore your database history.</p>
                  </div>
                ) : (
                  <Changes items={comp} />
                )}
              </section>
            ))}
          {page === 'Branches' &&
            (!w ? (
              <Blank go={() => go('Connections')} />
            ) : (
              <div className="branch-layout">
                <section className="panel">
                  <div className="panel-heading">
                    <div>
                      <h3>Database branches</h3>
                      <p>Each branch has an independent PostgreSQL database.</p>
                    </div>
                    <span className="branch-total">{w.branches.length} branches</span>
                  </div>
                  {w.branches.map((b) => (
                    <div className="branch-row" key={b.name}>
                      <div className="commit-symbol">
                        <GitBranch size={19} />
                      </div>
                      <div className="grow">
                        <div className="branch-title">
                          <b>{b.name}</b>
                          {w.branch === b.name && <span className="active-branch">Active</span>}
                        </div>
                        <div className="small muted branch-db">{b.database_name}</div>
                        <div className="small muted">
                          HEAD · {b.head_id?.slice(0, 8) ?? 'No commit'}
                        </div>
                      </div>
                      <button
                        className="secondary"
                        disabled={busy || !w.branchEnabled || w.branch === b.name || w.dirty}
                        onClick={() =>
                          run(async () => {
                            await api('/branches/switch', { name: b.name });
                            setW(null);
                            setComp(null);
                            setFrom('');
                            setTo('');
                            await refresh();
                            setNotice('Switched to ' + b.name + '.');
                          })
                        }
                      >
                        {w.branch === b.name ? 'Current' : 'Switch'}
                        {w.branch !== b.name && <ArrowRight size={14} />}
                      </button>
                    </div>
                  ))}
                </section>
                <section className="panel padded">
                  <div className="section-icon">
                    <GitBranch size={22} />
                  </div>
                  <h2>Create a branch</h2>
                  <p className="muted">
                    Fork the current committed state into a separate database. Your active branch
                    stays unchanged.
                  </p>
                  {!w.branchEnabled ? (
                    <p className="branch-warning">
                      Branch operations are available only in the local sample workspace.
                    </p>
                  ) : w.dirty ? (
                    <p className="branch-warning">
                      Create a baseline or commit pending changes first.
                    </p>
                  ) : (
                    <form
                      className="branch-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        run(async () => {
                          await api('/branches', { name: branchName });
                          setBranchName('');
                          await refresh();
                          setNotice('Isolated branch created successfully.');
                        });
                      }}
                    >
                      <label>
                        Branch name
                        <input
                          required
                          maxLength={40}
                          pattern={'[a-z][a-z0-9_\\-]{0,39}'}
                          value={branchName}
                          onChange={(e) => setBranchName(e.target.value)}
                          placeholder="feature-pricing"
                        />
                      </label>
                      <button className="primary" disabled={busy}>
                        <Plus size={17} />
                        Create branch
                      </button>
                    </form>
                  )}
                  <hr />
                  <h3>How it works</h3>
                  <p className="small muted">
                    Branches share historical commit references, but changes are made in independent
                    PostgreSQL databases. Close other SQL sessions on the source before creating a
                    branch. Switches never overwrite database data.
                  </p>
                </section>
              </div>
            ))}
          <footer>
            DBVerse <span>·</span> Local development edition <span>·</span> Built for relational
            database evolution
          </footer>
        </div>
      </main>
      {commitOpen && (
        <div className="overlay" onClick={() => !busy && setCommitOpen(false)}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                await api('/commits', { message, author });
                setCommitOpen(false);
                await refresh();
                setNotice('Commit created successfully.');
                go('Commits');
              });
            }}
          >
            <div className="panel-heading">
              <h2>{w?.baseline ? 'Create a commit' : 'Create initial baseline'}</h2>
              <button
                type="button"
                className="icon-button"
                onClick={() => setCommitOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            <p className="muted">
              The backend captures the current database state when you commit.
            </p>
            {error && <p className="alert error">{error}</p>}
            <label>
              Commit message
              <input
                autoFocus
                required
                maxLength={200}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your changes"
              />
            </label>
            <label>
              Author
              <input
                required
                maxLength={100}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </label>
            <div className="modal-actions">
              <button type="button" className="secondary" onClick={() => setCommitOpen(false)}>
                Cancel
              </button>
              <button className="primary" disabled={busy}>
                <GitCommitHorizontal size={17} />
                Create commit
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
function Blank({ go }: { go: () => void }) {
  return (
    <section className="panel empty">
      <Database size={35} />
      <h3>Connect your first database</h3>
      <p>Use a sample workspace or your own development PostgreSQL database.</p>
      <button className="primary" onClick={go}>
        Connect database <ArrowRight size={15} />
      </button>
    </section>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
