import { GitCommitHorizontal, RefreshCw } from 'lucide-react';

import type { Workspace } from '../types/database';
import ChangeList from '../components/ChangeList';
import EmptyWorkspace from '../components/EmptyWorkspace';

const CHANGE_FILTERS = ['All', 'INSERT', 'UPDATE', 'DELETE', 'SCHEMA'] as const;

interface ChangesPageProps {
  workspace: Workspace | null;
  busy: boolean;
  filter: string;
  onFilterChange: (filter: string) => void;
  onRefresh: () => void;
  onCreateCommit: () => void;
  onConnect: () => void;
}

export default function ChangesPage({
  workspace,
  busy,
  filter,
  onFilterChange,
  onRefresh,
  onCreateCommit,
  onConnect,
}: ChangesPageProps) {
  if (!workspace) {
    return <EmptyWorkspace onConnect={onConnect} />;
  }

  const changes = workspace.changes;

  const filteredChanges = changes.filter((change) => filter === 'All' || change.kind === filter);

  function getChangeCount(kind: string): number {
    if (kind === 'All') {
      return changes.length;
    }

    return changes.filter((change) => change.kind === kind).length;
  }

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>Uncommitted changes</h3>

          <p>Net differences between the baseline and the current capture</p>
        </div>

        <button className="secondary" disabled={busy} onClick={onRefresh}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      {!workspace.baseline ? (
        <div className="empty">
          <GitCommitHorizontal size={30} />

          <h3>Start with a baseline</h3>

          <p>Record the current database state before detecting changes.</p>

          <button className="primary" onClick={onCreateCommit} disabled={busy}>
            Create baseline
          </button>
        </div>
      ) : (
        <>
          <div className="tabs">
            {CHANGE_FILTERS.map((kind) => (
              <button
                key={kind}
                className={filter === kind ? 'selected' : ''}
                onClick={() => onFilterChange(kind)}
              >
                {kind === 'All' ? 'All changes' : kind}

                <span>{getChangeCount(kind)}</span>
              </button>
            ))}
          </div>

          <ChangeList items={filteredChanges} />
        </>
      )}
    </section>
  );
}
