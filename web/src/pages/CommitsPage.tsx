import { ShieldCheck } from 'lucide-react';
import CommitHistory from '../components/CommitHistory';
import EmptyWorkspace from '../components/EmptyWorkspace';
import type { Integrity, Workspace } from '../types/database';

interface CommitsPageProps {
  workspace: Workspace | null;
  integrity: Integrity | null;
  busy: boolean;
  onVerify: () => void;
  onConnect: () => void;
}

export default function CommitsPage({
  workspace,
  integrity,
  busy,
  onVerify,
  onConnect,
}: CommitsPageProps) {
  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h3>Commit history</h3>
          <p>Append-only application history · {workspace.branch}</p>
        </div>
        <button className="secondary" disabled={busy} onClick={onVerify}>
          <ShieldCheck size={16} />
          Verify history
        </button>
      </div>
      {integrity && (
        <div className={`integrity-result ${integrity.valid ? 'valid' : 'invalid'}`}>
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
      <CommitHistory commits={workspace.commits} />
    </section>
  );
}
