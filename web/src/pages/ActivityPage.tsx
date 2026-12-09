import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import EmptyWorkspace from '../components/EmptyWorkspace';
import { api } from '../services/api';
import type { ActivityResponse, AuditEvent } from '../types/activity';
import type { Workspace } from '../types/database';
import './activity.css';

interface ActivityPageProps {
  workspace: Workspace | null;
  busy: boolean;
  onConnect: () => void;
}

type OperationFilter = 'All' | AuditEvent['operation'];
const filters: OperationFilter[] = ['All', 'INSERT', 'UPDATE', 'DELETE'];

function EventDetails({ event }: { event: AuditEvent }) {
  return (
    <details className="audit-event">
      <summary>
        <span className={`change-tag ${event.operation.toLowerCase()}`}>{event.operation}</span>
        <div className="audit-event-title">
          <b>
            {event.schema_name}.{event.table_name}
          </b>
          <span className="muted small">
            {event.changed_fields.length
              ? event.changed_fields.join(', ')
              : event.operation === 'UPDATE'
                ? 'No value change'
                : 'Row event'}
          </span>
        </div>
        <span className="muted small">TX {event.transaction_id}</span>
        <time className="small muted" dateTime={event.occurred_at}>
          {new Date(event.occurred_at).toLocaleString()}
        </time>
      </summary>
      <div className="audit-event-body">
        <div className="audit-event-meta">
          <span>
            <b>Database role:</b> {event.database_user}
          </span>
          <span>
            <b>Application:</b> {event.application_name || 'Not supplied'}
          </span>
          <span>
            <b>Event:</b> #{event.id}
          </span>
          <span>
            <b>Primary key:</b> {event.primary_key_columns.join(', ') || 'None'}
          </span>
        </div>
        <div className="diff-pair">
          <div>
            <span className="diff-heading removed">Before · {event.before_key ?? '—'}</span>
            <pre>{event.before_json ?? 'No previous row'}</pre>
          </div>
          <div>
            <span className="diff-heading added">After · {event.after_key ?? '—'}</span>
            <pre>{event.after_json ?? 'No resulting row'}</pre>
          </div>
        </div>
      </div>
    </details>
  );
}

export default function ActivityPage({ workspace, busy, onConnect }: ActivityPageProps) {
  const [activity, setActivity] = useState<ActivityResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [filter, setFilter] = useState<OperationFilter>('All');
  const [table, setTable] = useState('All tables');
  const [copied, setCopied] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const inFlight = useRef(false);
  const connected = workspace !== null;

  const requestActivity = useCallback(
    async (enable = false) => {
      if (!connected || busy || inFlight.current) return;
      inFlight.current = true;
      setLoading(true);
      try {
        const result = enable
          ? await api<ActivityResponse>('/activity/enable', {})
          : await api<ActivityResponse>('/activity');
        setActivity(result);
        setError('');
        setUpdatedAt(new Date());
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
    },
    [connected, busy]
  );

  useEffect(() => {
    if (!connected || busy) return;
    void requestActivity();
    if (!autoRefresh) return;
    const interval = window.setInterval(() => void requestActivity(), 5000);
    return () => window.clearInterval(interval);
  }, [connected, busy, autoRefresh, requestActivity]);

  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;

  const events = activity?.events ?? [];
  const tracked = activity?.tables.filter((item) => item.tracked) ?? [];
  const missing = activity?.tables.filter((item) => item.supported && !item.tracked) ?? [];
  const unsupported = activity?.tables.filter((item) => !item.supported) ?? [];
  const tableNames = Array.from(new Set(events.map((event) => event.table_name))).sort();
  const visible = events.filter(
    (event) =>
      (filter === 'All' || event.operation === filter) &&
      (table === 'All tables' || event.table_name === table)
  );
  const disabled = busy || loading;
  const database =
    activity?.database ??
    workspace.branches.find((item) => item.name === workspace.branch)?.database_name ??
    workspace.project.name;
  const command = `docker compose exec target psql -U demo -d ${database}`;

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setError('Clipboard unavailable. Copy the connection command manually.');
    }
  }

  return (
    <div className="audit-page">
      {error && (
        <div role="alert" className="alert error">
          {error}
        </div>
      )}
      <section className="panel padded audit-intro">
        <div className="audit-intro-copy">
          <div className="eyebrow">TRANSACTION-AWARE CAPTURE</div>
          <h2>Every committed row event.</h2>
          <p className="muted">
            Inspect changes as they happened, even when the final database state is unchanged.
          </p>
          <div className="audit-connection">
            <span>
              <b>Branch:</b> {workspace.branch}
            </span>
            <span>
              <b>Database:</b> <code>{database}</code>
            </span>
          </div>
          {activity?.supported && ['localhost', '127.0.0.1'].includes(window.location.hostname) && (
            <div className="audit-command">
              <code>{command}</code>
              <button className="secondary" onClick={copyCommand}>
                <Copy size={14} />
                {copied ? 'Copied' : 'Copy command'}
              </button>
            </div>
          )}
        </div>
        <div className="audit-capture-status">
          <ShieldCheck size={24} />
          <b>
            {activity
              ? !activity.supported
                ? 'Not available'
                : tracked.length
                  ? 'Capture installed'
                  : 'Capture not enabled'
              : 'Checking capture…'}
          </b>
          <span className="small muted">{tracked.length} tracked table(s)</span>
          {!activity && (
            <button
              className="secondary"
              disabled={disabled}
              onClick={() => void requestActivity()}
            >
              Retry / refresh
            </button>
          )}
          {activity?.supported && (
            <button
              className="primary"
              disabled={disabled}
              onClick={() => void requestActivity(true)}
            >
              {activity.installed ? 'Sync triggers' : 'Enable capture'}
            </button>
          )}
        </div>
      </section>
      {activity && !activity.supported && (
        <section className="panel padded">
          <p>
            Row capture is available only for the local sample workspace and its public schema.
            External databases are not modified.
          </p>
        </section>
      )}
      {activity?.supported && (
        <>
          {missing.length > 0 && (
            <div className="audit-note">
              {missing.length} eligible table(s) are not tracked:{' '}
              {missing.map((item) => item.name).join(', ')}. Enable or sync capture to install
              triggers.
            </div>
          )}
          {unsupported.length > 0 && (
            <div className="audit-note">
              Unsupported table types: {unsupported.map((item) => item.name).join(', ')}.
            </div>
          )}
          <section className="audit-stats" aria-label="Latest event counts">
            {(['INSERT', 'UPDATE', 'DELETE'] as const).map((operation) => (
              <div className="panel padded" key={operation}>
                <span className={`change-tag ${operation.toLowerCase()}`}>{operation}</span>
                <strong>{events.filter((event) => event.operation === operation).length}</strong>
                <span className="small muted">In the latest 100 events</span>
              </div>
            ))}
          </section>
          <section className="panel">
            <div className="panel-heading audit-heading">
              <div>
                <h3>Activity timeline</h3>
                <p>Latest 100 visible events, by event ID (not commit order).</p>
              </div>
              <div className="audit-controls">
                <label className="audit-auto">
                  <input
                    type="checkbox"
                    checked={autoRefresh}
                    onChange={(event) => setAutoRefresh(event.target.checked)}
                  />{' '}
                  Auto-refresh (5s)
                </label>
                <button
                  className="secondary"
                  disabled={disabled}
                  onClick={() => void requestActivity()}
                >
                  <RefreshCw size={15} /> Refresh
                </button>
              </div>
            </div>
            <div className="audit-filter-row">
              <div className="tabs">
                {filters.map((value) => (
                  <button
                    key={value}
                    className={filter === value ? 'selected' : ''}
                    onClick={() => setFilter(value)}
                  >
                    {value === 'All' ? 'All events' : value}
                  </button>
                ))}
              </div>
              <select
                aria-label="Filter by table"
                value={table}
                onChange={(event) => setTable(event.target.value)}
              >
                <option>All tables</option>
                {tableNames.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </div>
            {visible.length ? (
              visible.map((event) => <EventDetails key={event.id} event={event} />)
            ) : (
              <div className="empty">
                <Activity size={28} />
                <h3>{loading ? 'Loading activity' : 'No events to display'}</h3>
                <p>
                  {activity.installed
                    ? 'Make a committed SQL change on a tracked table or change the filters.'
                    : 'Enable capture to record future row changes.'}
                </p>
              </div>
            )}
            <p className="audit-footer small muted">
              {visible.length} of {events.length} loaded events ·{' '}
              {updatedAt ? `Updated ${updatedAt.toLocaleTimeString()}` : 'Not refreshed yet'}
            </p>
          </section>
          <p className="small muted">
            Capture records full row values. Use synthetic development data only. DDL, TRUNCATE and
            rolled-back writes are not recorded here; schema differences remain in Changes.
          </p>
        </>
      )}
    </div>
  );
}
