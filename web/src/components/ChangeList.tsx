import { Check, ChevronDown } from 'lucide-react';
import type { Change } from '../types/database';

interface ChangeListProps {
  items: Change[];
}

export default function ChangeList({ items }: ChangeListProps) {
  if (items.length === 0) {
    return (
      <div className="change-list">
        <div className="empty">
          <Check size={27} />
          <h3>No differences</h3>
          <p>The selected database states are identical within the supported scope.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="change-list">
      {items.map((change, index) => (
        <details className="change" key={`${change.table}-${change.key}-${index}`}>
          <summary>
            <span className={`change-tag ${change.kind.toLowerCase()}`}>{change.kind}</span>

            <b>{change.table}</b>
            <code>{change.key}</code>

            <span className="muted field-label">{change.fields.join(', ')}</span>

            <ChevronDown size={16} />
          </summary>

          <div className="diff-pair">
            <div>
              <span className="diff-heading removed">Before</span>

              <pre>{JSON.stringify(change.before, null, 2)}</pre>
            </div>

            <div>
              <span className="diff-heading added">After</span>

              <pre>{JSON.stringify(change.after, null, 2)}</pre>
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}
