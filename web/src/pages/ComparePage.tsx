import { ArrowLeftRight, ArrowRight, GitCompare } from 'lucide-react';
import ChangeList from '../components/ChangeList';
import EmptyWorkspace from '../components/EmptyWorkspace';
import type { Change, Workspace } from '../types/database';

interface ComparePageProps {
  workspace: Workspace | null;
  from: string;
  to: string;
  comparison: Change[] | null;
  busy: boolean;
  onFromChange: (id: string) => void;
  onToChange: (id: string) => void;
  onCompare: () => void;
  onConnect: () => void;
}

export default function ComparePage({
  workspace,
  from,
  to,
  comparison,
  busy,
  onFromChange,
  onToChange,
  onCompare,
  onConnect,
}: ComparePageProps) {
  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;

  return (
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
        onSubmit={(event) => {
          event.preventDefault();
          onCompare();
        }}
      >
        <label>
          Base version
          <select required value={from} onChange={(event) => onFromChange(event.target.value)}>
            <option value="">Select commit</option>
            {workspace.versions.map((commit) => (
              <option key={commit.id} value={commit.id}>
                {commit.id.slice(0, 8)} · {commit.message}
              </option>
            ))}
          </select>
        </label>
        <ArrowRight size={19} />
        <label>
          Target version
          <select required value={to} onChange={(event) => onToChange(event.target.value)}>
            <option value="">Select commit</option>
            {workspace.versions.map((commit) => (
              <option key={commit.id} value={commit.id}>
                {commit.id.slice(0, 8)} · {commit.message}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={busy || !from || !to}>
          Compare
        </button>
      </form>
      {comparison === null ? (
        <div className="empty">
          <GitCompare size={30} />
          <h3>Choose two versions</h3>
          <p>Create at least two commits to explore your database history.</p>
        </div>
      ) : (
        <ChangeList items={comparison} />
      )}
    </section>
  );
}
