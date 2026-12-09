import { useState } from 'react';
import { GitCompare, ShieldCheck } from 'lucide-react';
import EmptyWorkspace from '../components/EmptyWorkspace';
import ChangeList from '../components/ChangeList';
import { api } from '../services/api';
import type { Workspace } from '../types/database';
import type { MergeChoice, MergePreview, MergeResult } from '../types/merge';
import './merge.css';

interface MergePageProps {
  workspace: Workspace | null;
  busy: boolean;
  onConnect: () => void;
  onMerged: () => void;
}

export default function MergePage({ workspace, busy, onConnect, onMerged }: MergePageProps) {
  const [source, setSource] = useState('');
  const [choices, setChoices] = useState<Record<string, MergeChoice>>({});
  const [plan, setPlan] = useState<MergePreview | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<MergeResult | null>(null);
  const [author, setAuthor] = useState('Developer');
  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;
  const target = workspace.branch;
  const disabled = busy || loading;
  const request = { source, target, choices };
  const ready = plan && !stale && plan.unresolved.length === 0;

  async function run(operation: () => Promise<void>) {
    setLoading(true);
    setError('');
    try {
      await operation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }
  function preview() {
    setConfirmed(false);
    setStale(true);
    setResult(null);
    void run(async () => {
      const response = await api<MergePreview>('/merge/preview', request);
      setPlan(response);
      setStale(false);
    });
  }
  function apply() {
    if (!plan || !ready || !confirmed) return;
    void run(async () => {
      setPlan(await api<MergePreview>('/merge/apply', { ...request, token: plan.token }));
      setConfirmed(false);
      onMerged();
    });
  }
  function record() {
    if (!plan || !ready || !plan.readyToRecord) return;
    void run(async () => {
      const response = await api<MergeResult>('/merge/record', {
        ...request,
        token: plan.token,
        author,
      });
      setResult(response);
      setPlan(null);
      setChoices({});
      setConfirmed(false);
      onMerged();
    });
  }

  return (
    <div className="merge-page">
      <section className="panel merge-panel">
        <div className="panel-heading">
          <div>
            <h3>Three-way database merge</h3>
            <p>Combine committed branch changes into the active database.</p>
          </div>
          <GitCompare size={23} />
        </div>
        <p className="muted">
          Target: <b>{target}</b>. Only committed source changes are included. Schema changes are
          not supported.
        </p>
        <label>
          Source branch
          <select
            value={source}
            disabled={disabled}
            onChange={(e) => {
              setSource(e.target.value);
              setPlan(null);
              setChoices({});
              setConfirmed(false);
              setStale(false);
              setResult(null);
            }}
          >
            <option value="">Select source branch</option>
            {workspace.branches
              .filter((b) => b.name !== target && b.head_id)
              .map((b) => (
                <option key={b.name} value={b.name}>
                  {b.name}
                </option>
              ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={disabled || !source || !workspace.branchEnabled}
          onClick={preview}
        >
          Preview merge
        </button>
        <p className="muted small">
          Apply data first, then record the two-parent merge commit. Do not create a normal commit
          or switch branches between those steps.
        </p>
        {error && (
          <div role="alert" className="alert error">
            {error}
          </div>
        )}
        {result && (
          <div role="status" className="alert success">
            <ShieldCheck size={18} /> Merge commit recorded: <code>{result.id.slice(0, 12)}</code>
            <div>
              Parents: {result.parentId.slice(0, 12)} · {result.mergeParentId.slice(0, 12)}
            </div>
          </div>
        )}
      </section>
      {plan && (
        <>
          <section className="panel merge-panel">
            <h3>Merge analysis</h3>
            <div className="merge-meta">
              <span>
                Base <code>{plan.base.slice(0, 10)}</code>
              </span>
              <span>
                Target <code>{plan.targetHead.slice(0, 10)}</code>
              </span>
              <span>
                Source <code>{plan.sourceHead.slice(0, 10)}</code>
              </span>
            </div>
            <p>
              {plan.conflicts.length} conflicts · {plan.unresolved.length} unresolved in last
              preview · {plan.changes.length} planned row operations
            </p>
            {plan.conflicts.map((conflict) => (
              <div className="merge-conflict" key={conflict.id}>
                <b>
                  {conflict.table} · {conflict.field ?? 'whole row'} · {conflict.kind}
                </b>
                <code>{conflict.key}</code>
                <div className="merge-values">
                  {(['base', 'target', 'source'] as const).map((side) => (
                    <div key={side}>
                      <strong>{side}</strong>
                      <pre>{JSON.stringify(conflict[side], null, 2)}</pre>
                    </div>
                  ))}
                </div>
                <label>
                  Resolution
                  <select
                    disabled={disabled}
                    value={choices[conflict.id] ?? ''}
                    onChange={(e) => {
                      const value = e.target.value as MergeChoice | '';
                      setChoices((previous) => {
                        const next = { ...previous };
                        if (value) next[conflict.id] = value;
                        else delete next[conflict.id];
                        return next;
                      });
                      setStale(true);
                      setConfirmed(false);
                    }}
                  >
                    <option value="">Choose a version</option>
                    <option value="target">Keep target</option>
                    <option value="source">Take source</option>
                  </select>
                </label>
              </div>
            ))}
            {stale && <p className="muted">Generate a fresh preview after changing resolutions.</p>}
            {plan.conflicts.length > 0 && (
              <button className="secondary" disabled={disabled} onClick={preview}>
                Recalculate preview
              </button>
            )}
          </section>
          <section className="panel merge-panel">
            <h3>Changes to target</h3>
            <ChangeList items={plan.changes} />
            {ready && !plan.readyToRecord && (
              <>
                <label className="merge-confirm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    disabled={disabled}
                  />{' '}
                  I reviewed the changes and approve applying them to {target}.
                </label>
                <button className="primary" disabled={disabled || !confirmed} onClick={apply}>
                  Apply merge atomically
                </button>
              </>
            )}
            {ready && plan.readyToRecord && (
              <>
                <div className="alert success">
                  Target matches the planned state. Record the merge commit to complete the merge.
                </div>
                <label>
                  Commit author
                  <input
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    maxLength={100}
                    disabled={disabled}
                  />
                </label>
                <button className="primary" disabled={disabled || !author.trim()} onClick={record}>
                  Record merge commit
                </button>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
