import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Database,
  GitBranch,
  GitCommitHorizontal,
  GitCompare,
  Table2,
} from 'lucide-react';
import CommitHistory from '../components/CommitHistory';
import type { Workspace } from '../types/database';

interface OverviewPageProps {
  workspace: Workspace | null;
  busy: boolean;
  onConnectSample: () => void;
  onReviewChanges: () => void;
  onViewHistory: () => void;
}

export default function OverviewPage({
  workspace,
  busy,
  onConnectSample,
  onReviewChanges,
  onViewHistory,
}: OverviewPageProps) {
  const tables = workspace?.snapshot.tables ?? [];
  const commits = workspace?.commits ?? [];
  const changes = workspace?.changes ?? [];
  const stats = [
    {
      label: 'Tracked tables',
      value: workspace ? tables.length : '—',
      icon: Table2,
      detail: 'Supported base tables',
    },
    {
      label: 'Total records',
      value: workspace
        ? tables.reduce((total, table) => total + table.rows.length, 0).toLocaleString()
        : '—',
      icon: Database,
      detail: 'Current captured state',
    },
    {
      label: 'Commits',
      value: workspace ? commits.length : '—',
      icon: GitCommitHorizontal,
      detail: `On ${workspace?.branch ?? 'main'} branch`,
    },
    {
      label: 'Pending changes',
      value: workspace?.baseline ? changes.length : '—',
      icon: Activity,
      detail: workspace && !workspace.baseline ? 'Baseline required' : 'Since last commit',
    },
  ];

  return (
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
          <p>Track what changed, preserve your history and understand your data with confidence.</p>
          <button
            className="hero-btn"
            disabled={busy}
            onClick={workspace ? onReviewChanges : onConnectSample}
          >
            {workspace ? 'Review changes' : 'Connect sample database'}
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
          {workspace
            ? `${workspace.project.name} / ${workspace.project.schema}`
            : 'POSTGRESQL · LOCAL FIRST'}
        </span>
      </section>
      <div className="stats">
        {stats.map((stat) => (
          <div className="panel stat" key={stat.label}>
            <div className="stat-head">
              {stat.label}
              <stat.icon size={17} />
            </div>
            <strong>{stat.value}</strong>
            <span>{stat.detail}</span>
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
            <button className="text-button" onClick={onViewHistory}>
              View history <ArrowUpRight size={15} />
            </button>
          </div>
          <CommitHistory commits={commits} compact />
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Working changes</h3>
              <p>Compared with the latest commit</p>
            </div>
            <button className="text-button" onClick={onReviewChanges}>
              Review <ArrowUpRight size={15} />
            </button>
          </div>
          {workspace?.baseline ? (
            <div className="change-stats">
              {(['INSERT', 'UPDATE', 'DELETE', 'SCHEMA'] as const).map((kind) => (
                <div key={kind}>
                  <span className={`change-tag ${kind.toLowerCase()}`}>{kind}</span>
                  <b>{changes.filter((change) => change.kind === kind).length}</b>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty">
              <Activity size={28} />
              <h3>{workspace ? 'Create a baseline' : 'Connect a database'}</h3>
              <p>Once a baseline is recorded, changes appear here.</p>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
