import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import EmptyWorkspace from '../components/EmptyWorkspace';
import { api } from '../services/api';
import type { ActivityResponse } from '../types/activity';
import type { Workspace } from '../types/database';
import type { RecoveryPreview, RecoveryResult } from '../types/recovery';
import './recovery.css';

interface RecoveryPageProps {
  workspace: Workspace | null;
  busy: boolean;
  onConnect: () => void;
  onRecovered: () => void;
}

export default function RecoveryPage({
  workspace,
  busy,
  onConnect,
  onRecovered,
}: RecoveryPageProps) {
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [eventId, setEventId] = useState('');
  const [plan, setPlan] = useState<RecoveryPreview | null>(null);
  const [result, setResult] = useState<RecoveryResult | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const connected = workspace !== null;
  const branch = workspace?.branch;

  const reload = useCallback(async () => {
    if (!connected || !branch) return;
    setLoading(true);
    setPlan(null);
    setConfirmed(false);
    setError('');
    try {
      const data = await api<ActivityResponse>('/activity');
      if (data.branch !== branch) throw new Error('Active branch changed. Refresh the workspace.');
      setActivity(data);
    } catch (cause) {
      setActivity(null);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [connected, branch]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function preview() {
    if (!activity || loading || busy) return;
    setPlan(null);
    setResult(null);
    setConfirmed(false);
    setError('');
    setLoading(true);
    try {
      setPlan(
        await api<RecoveryPreview>('/recovery/preview', {
          eventId,
          branch: activity.branch,
          database: activity.database,
        })
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }

  async function apply() {
    if (!plan || !confirmed || loading || busy) return;
    setLoading(true);
    setError('');
    try {
      const response = await api<RecoveryResult>('/recovery/apply', {
        eventId: plan.eventId,
        branch: plan.branch,
        database: plan.database,
        token: plan.token,
      });
      setResult(response);
      setPlan(null);
      setConfirmed(false);
      onRecovered();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setPlan(null);
      setConfirmed(false);
    } finally {
      setLoading(false);
    }
  }

  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;
  const deletions = activity?.events.filter((event) => event.operation === 'DELETE') ?? [];
  const disabled = busy || loading;

  return (
    <div className="recovery-page">
      <section className="panel recovery-panel">
        <div className="panel-heading">
          <div>
            <h3>Selective row recovery</h3>
            <p>
              Restore a deleted row and its required missing parents without replacing the database.
            </p>
          </div>
          <button className="secondary" disabled={disabled} onClick={() => void reload()}>
            <RefreshCw size={15} />
            Refresh events
          </button>
        </div>
        <p className="small muted">
          Branch: {branch} · Database: {activity?.database ?? 'Loading'}
        </p>
        {error && (
          <p role="alert" className="alert error">
            {error}
          </p>
        )}
        {result && (
          <div role="status" className="alert success">
            <ShieldCheck size={18} /> Restored {result.restored} row(s) in transaction{' '}
            {result.transactionId}. Review Changes and create a version commit when ready.
          </div>
        )}
        {activity && (!activity.supported || !activity.installed) && (
          <p className="muted">
            Connect the local sample workspace and enable capture in Activity before recovery.
          </p>
        )}
        {activity?.supported && activity.installed && (
          <form
            className="recovery-form"
            onSubmit={(event) => {
              event.preventDefault();
              void preview();
            }}
          >
            <label>
              Recent DELETE events
              <select
                disabled={disabled}
                value={deletions.some((event) => event.id === eventId) ? eventId : ''}
                onChange={(event) => {
                  setEventId(event.target.value);
                  setPlan(null);
                  setConfirmed(false);
                  setResult(null);
                }}
              >
                <option value="">Choose a deleted record</option>
                {deletions.map((event) => (
                  <option key={event.id} value={event.id}>
                    #{event.id} · {event.table_name} · {event.before_key ?? 'No key'} · TX{' '}
                    {event.transaction_id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              DELETE event ID (including older events)
              <input
                required
                pattern="[1-9][0-9]{0,18}"
                value={eventId}
                disabled={disabled}
                onChange={(event) => {
                  setEventId(event.target.value);
                  setPlan(null);
                  setConfirmed(false);
                  setResult(null);
                }}
                placeholder="e.g. 12"
              />
            </label>
            <button className="primary" disabled={disabled || !eventId}>
              Preview recovery
            </button>
          </form>
        )}
        <p className="muted small">
          Only audited DELETE events are supported. Missing parents must have one matching DELETE
          event in the same transaction. Existing rows are never overwritten. Other constraints can
          still reject execution.
        </p>
      </section>
      {plan && (
        <section className="panel recovery-panel">
          <div className="panel-heading">
            <div>
              <h3>Recovery plan</h3>
              <p>
                Source transaction {plan.transactionId} · {plan.steps.length} row(s) · parent-first
                order
              </p>
            </div>
          </div>
          <ol className="recovery-steps">
            {plan.steps.map((step) => (
              <li key={step.eventId}>
                <details>
                  <summary>
                    <b>{step.table}</b> · {step.key}{' '}
                    <span className="muted small">
                      {step.reason === 'selected' ? 'Selected row' : 'Required parent'} · Event #
                      {step.eventId}
                    </span>
                  </summary>
                  <pre>{step.row}</pre>
                </details>
              </li>
            ))}
          </ol>
          <h3>Foreign-key references</h3>
          {plan.references.length === 0 ? (
            <p className="muted">No required foreign-key references.</p>
          ) : (
            <div className="recovery-references">
              {plan.references.map((reference, index) => (
                <p key={index}>
                  <b>{reference.constraint}</b> · {reference.parentTable} {reference.parentKey} ·{' '}
                  {reference.status === 'existing'
                    ? 'Already present'
                    : `Restore event #${reference.parentEventId}`}
                </p>
              ))}
            </div>
          )}
          <label className="recovery-confirm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={disabled}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I reviewed the rows and want to restore them to this branch.
          </label>
          <button
            className="primary"
            disabled={disabled || !confirmed}
            onClick={() => void apply()}
          >
            Apply recovery atomically
          </button>
          <p className="small muted">
            The server rechecks the preview under database locks. PostgreSQL rolls back all inserts
            if any step fails.
          </p>
        </section>
      )}
    </div>
  );
}
