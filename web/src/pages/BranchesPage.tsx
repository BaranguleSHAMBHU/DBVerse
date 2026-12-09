import { ArrowRight, GitBranch, Plus } from 'lucide-react';
import EmptyWorkspace from '../components/EmptyWorkspace';
import type { Workspace } from '../types/database';

interface BranchesPageProps {
  workspace: Workspace | null;
  busy: boolean;
  branchName: string;
  onNameChange: (name: string) => void;
  onSwitch: (name: string) => void;
  onCreate: () => void;
  onConnect: () => void;
}

export default function BranchesPage({
  workspace,
  busy,
  branchName,
  onNameChange,
  onSwitch,
  onCreate,
  onConnect,
}: BranchesPageProps) {
  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;

  return (
    <div className="branch-layout">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Database branches</h3>
            <p>Each branch has an independent PostgreSQL database.</p>
          </div>
          <span className="branch-total">{workspace.branches.length} branches</span>
        </div>
        {workspace.branches.map((branch) => (
          <div className="branch-row" key={branch.name}>
            <div className="commit-symbol">
              <GitBranch size={19} />
            </div>
            <div className="grow">
              <div className="branch-title">
                <b>{branch.name}</b>
                {workspace.branch === branch.name && <span className="active-branch">Active</span>}
              </div>
              <div className="small muted branch-db">{branch.database_name}</div>
              <div className="small muted">HEAD · {branch.head_id?.slice(0, 8) ?? 'No commit'}</div>
            </div>
            <button
              className="secondary"
              disabled={
                busy ||
                !workspace.branchEnabled ||
                workspace.branch === branch.name ||
                workspace.dirty
              }
              onClick={() => onSwitch(branch.name)}
            >
              {workspace.branch === branch.name ? 'Current' : 'Switch'}
              {workspace.branch !== branch.name && <ArrowRight size={14} />}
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
          Fork the current committed state into a separate database. Your active branch stays
          unchanged.
        </p>
        {!workspace.branchEnabled ? (
          <p className="branch-warning">
            Branch operations are available only in the local sample workspace.
          </p>
        ) : workspace.dirty || !workspace.baseline ? (
          <p className="branch-warning">Create a baseline or commit pending changes first.</p>
        ) : (
          <form
            className="branch-form"
            onSubmit={(event) => {
              event.preventDefault();
              onCreate();
            }}
          >
            <label>
              Branch name
              <input
                required
                maxLength={40}
                pattern={'[a-z][a-z0-9_\\-]{0,39}'}
                value={branchName}
                onChange={(event) => onNameChange(event.target.value)}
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
          PostgreSQL databases. Close other SQL sessions on the source before creating a branch.
          Switches never overwrite database data.
        </p>
      </section>
    </div>
  );
}
