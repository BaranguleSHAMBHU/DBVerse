import { GitCommitHorizontal } from 'lucide-react';
import type { Commit } from '../types/database';

interface CommitHistoryProps {
  commits: Commit[];
  compact?: boolean;
}

export default function CommitHistory({ commits, compact = false }: CommitHistoryProps) {
  if (commits.length === 0) {
    return (
      <div className="empty">
        <GitCommitHorizontal size={28} />

        <h3>No commits yet</h3>

        <p>Create your first baseline to start tracking versions.</p>
      </div>
    );
  }

  const visibleCommits = compact ? commits.slice(0, 4) : commits;

  return (
    <div>
      {visibleCommits.map((commit) => {
        const changeCount = Object.values(commit.summary).reduce(
          (total, count) => total + count,
          0
        );

        const formattedDate = new Date(commit.created_at).toLocaleString();

        return (
          <div className="commit-row" key={commit.id}>
            <div className="commit-symbol">
              <GitCommitHorizontal size={19} />
            </div>

            <div className="grow">
              <b>{commit.message}</b>

              <div className="muted small">
                {commit.author} · {formattedDate}
              </div>
            </div>

            <code>{commit.id.slice(0, 8)}</code>

            <span className="small muted">{changeCount} changes</span>
          </div>
        );
      })}
    </div>
  );
}
