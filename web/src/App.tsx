import { useEffect, useState } from 'react';
import {
  Activity,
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
  X,
} from 'lucide-react';
import './style.css';
import { api } from './services/api';
import type { Change, Integrity, Workspace } from './types/database';
import OverviewPage from './pages/OverviewPage';
import ExplorerPage from './pages/ExplorerPage';
import ChangesPage from './pages/ChangesPage';
import CommitsPage from './pages/CommitsPage';
import ComparePage from './pages/ComparePage';
import BranchesPage from './pages/BranchesPage';
import ConnectionsPage, { type ConnectionForm } from './pages/ConnectionsPage';
import ActivityPage from './pages/ActivityPage';
import RecoveryPage from './pages/RecoveryPage';
import MergePage from './pages/MergePage';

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
  {
    name: 'Activity',
    icon: Activity,
    desc: 'Inspect committed database operations and transaction history.',
  },
  {
    name: 'Recovery',
    icon: ShieldCheck,
    desc: 'Restore deleted records and their relational dependencies.',
  },
  {
    name: 'Merge',
    icon: GitCompare,
    desc: 'Combine branch changes and resolve database conflicts.',
  },
] as const;

type Page = (typeof pages)[number]['name'];

const initialConnection: ConnectionForm = {
  host: '127.0.0.1',
  port: '5434',
  database: 'shop_demo',
  user: 'demo',
  password: '',
  schema: 'public',
};

export default function App() {
  const [page, setPage] = useState<Page>('Overview');
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobile, setMobile] = useState(false);
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState('Data');
  const [filter, setFilter] = useState('All');
  const [commitOpen, setCommitOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [author, setAuthor] = useState('Developer');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [comparison, setComparison] = useState<Change[] | null>(null);
  const [branchName, setBranchName] = useState('');
  const [integrity, setIntegrity] = useState<Integrity | null>(null);
  const [form, setForm] = useState<ConnectionForm>(initialConnection);

  // Centralize loading and error handling for user-initiated API operations.
  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    const data = await api<Workspace>('/workspace');
    setWorkspace(data);
    setIntegrity(null);
    setOnline(true);
    setSelected((previous) =>
      data.snapshot.tables.some((table) => table.name === previous)
        ? previous
        : (data.snapshot.tables[0]?.name ?? '')
    );
  }

  useEffect(() => {
    api<{ ok: boolean; project: unknown }>('/health')
      .then(async (health) => {
        setOnline(true);
        if (health.project) await refresh();
      })
      .catch(() => setOnline(false));
  }, []);

  function navigate(destination: Page) {
    setPage(destination);
    setMobile(false);
    setFilter('All');
    setError('');
  }

  function clearComparison() {
    setComparison(null);
    setFrom('');
    setTo('');
  }

  function connect(sample: boolean) {
    return run(async () => {
      await api('/connect', sample ? { demo: true } : form);
      setWorkspace(null);
      clearComparison();
      await refresh();
      setForm((previous) => ({ ...previous, password: '' }));
      setNotice('Database connected successfully.');
      navigate('Overview');
    });
  }

  function openCommitDialog() {
    setMessage(workspace?.baseline ? '' : 'Initial database baseline');
    setCommitOpen(true);
  }

  function createCommit() {
    return run(async () => {
      await api('/commits', { message, author });
      setCommitOpen(false);
      await refresh();
      setNotice('Commit created successfully.');
      navigate('Commits');
    });
  }

  function verifyHistory() {
    return run(async () => {
      setIntegrity(await api<Integrity>('/integrity'));
    });
  }

  function compareVersions() {
    return run(async () => {
      const result = await api<{ changes: Change[] }>(
        `/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      setComparison(result.changes);
    });
  }

  function switchBranch(name: string) {
    return run(async () => {
      await api('/branches/switch', { name });
      setWorkspace(null);
      clearComparison();
      await refresh();
      setNotice(`Switched to ${name}.`);
    });
  }

  function createBranch() {
    return run(async () => {
      await api('/branches', { name: branchName });
      setBranchName('');
      await refresh();
      setNotice('Isolated branch created successfully.');
    });
  }

  const openConnections = () => navigate('Connections');
  const refreshWorkspace = () => run(refresh);
  const changeCount = workspace?.changes.length ?? 0;

  return (
    <div className="app">
      <aside className={`sidebar ${mobile ? 'open' : ''}`}>
        <a
          className="brand"
          href="#overview"
          onClick={(event) => {
            event.preventDefault();
            navigate('Overview');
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
            <b>{workspace?.project.name ?? 'Local workspace'}</b>
            <small>{workspace ? 'PostgreSQL' : 'No database connected'}</small>
          </div>
          <ChevronDown size={14} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        {pages
          .filter((item) => item.name !== 'Connections')
          .map((item) => (
            <button
              key={item.name}
              className={`nav ${page === item.name ? 'active' : ''}`}
              onClick={() => navigate(item.name)}
            >
              <item.icon size={18} />
              {item.name}
              {item.name === 'Changes' && changeCount > 0 && (
                <span className="nav-count">{changeCount}</span>
              )}
            </button>
          ))}
        <div className="nav-label lower">MANAGE</div>
        <button
          className={`nav ${page === 'Connections' ? 'active' : ''}`}
          onClick={openConnections}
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
            <span className={`status ${workspace ? 'connected' : ''}`}>
              <i />
              {workspace ? 'Connected' : online ? 'Ready to connect' : 'API offline'}
            </span>
            <div className="branch-pill">
              <GitBranch size={15} />
              {workspace?.branch ?? 'main'}
            </div>
            <button
              className="icon-button"
              title="Refresh"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (workspace) await refresh();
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
              <p>{pages.find((item) => item.name === page)?.desc}</p>
            </div>
            <button
              className="primary"
              disabled={busy}
              onClick={workspace ? openCommitDialog : openConnections}
            >
              <Plus size={17} />
              {workspace ? 'New commit' : 'Connect database'}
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
            <OverviewPage
              workspace={workspace}
              busy={busy}
              onConnectSample={() => connect(true)}
              onReviewChanges={() => navigate('Changes')}
              onViewHistory={() => navigate('Commits')}
            />
          )}
          {page === 'Explorer' && (
            <ExplorerPage
              workspace={workspace}
              busy={busy}
              selected={selected}
              tab={tab}
              onSelect={setSelected}
              onTabChange={setTab}
              onRefresh={refreshWorkspace}
              onConnect={openConnections}
            />
          )}
          {page === 'Changes' && (
            <ChangesPage
              workspace={workspace}
              busy={busy}
              filter={filter}
              onFilterChange={setFilter}
              onRefresh={refreshWorkspace}
              onCreateCommit={openCommitDialog}
              onConnect={openConnections}
            />
          )}
          {page === 'Commits' && (
            <CommitsPage
              workspace={workspace}
              integrity={integrity}
              busy={busy}
              onVerify={verifyHistory}
              onConnect={openConnections}
            />
          )}
          {page === 'Compare' && (
            <ComparePage
              workspace={workspace}
              from={from}
              to={to}
              comparison={comparison}
              busy={busy}
              onFromChange={(id) => {
                setFrom(id);
                setComparison(null);
              }}
              onToChange={(id) => {
                setTo(id);
                setComparison(null);
              }}
              onCompare={compareVersions}
              onConnect={openConnections}
            />
          )}
          {page === 'Branches' && (
            <BranchesPage
              workspace={workspace}
              busy={busy}
              branchName={branchName}
              onNameChange={setBranchName}
              onSwitch={switchBranch}
              onCreate={createBranch}
              onConnect={openConnections}
            />
          )}
          {page === 'Activity' && (
            <ActivityPage
              key={JSON.stringify([
                workspace?.project.host,
                workspace?.project.name,
                workspace?.project.schema,
                workspace?.branch,
              ])}
              workspace={workspace}
              busy={busy}
              onConnect={openConnections}
            />
          )}
          {page === 'Recovery' && (
            <RecoveryPage
              key={JSON.stringify([
                workspace?.project.host,
                workspace?.project.name,
                workspace?.project.schema,
                workspace?.branch,
              ])}
              workspace={workspace}
              busy={busy}
              onConnect={openConnections}
              onRecovered={refreshWorkspace}
            />
          )}
          {page === 'Merge' && (
            <MergePage
              key={JSON.stringify([
                workspace?.project.host,
                workspace?.project.name,
                workspace?.project.schema,
                workspace?.branch,
              ])}
              workspace={workspace}
              busy={busy}
              onConnect={openConnections}
              onMerged={refreshWorkspace}
            />
          )}
          {page === 'Connections' && (
            <ConnectionsPage
              workspace={workspace}
              form={form}
              busy={busy}
              onFormChange={setForm}
              onConnect={connect}
            />
          )}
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
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              createCommit();
            }}
          >
            <div className="panel-heading">
              <h2>{workspace?.baseline ? 'Create a commit' : 'Create initial baseline'}</h2>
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
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Describe your changes"
              />
            </label>
            <label>
              Author
              <input
                required
                maxLength={100}
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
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
