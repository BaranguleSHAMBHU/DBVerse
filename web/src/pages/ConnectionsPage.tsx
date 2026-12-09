import { useState } from 'react';
import { Database, ArrowRight, ShieldCheck, Save } from 'lucide-react';
import type { Workspace } from '../types/database';
import { api } from '../services/api';

// Retained for compatibility with the existing App connection state.
export interface ConnectionForm {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  schema: string;
}
interface ConnectionsPageProps {
  workspace: Workspace | null;
  form: ConnectionForm;
  busy: boolean;
  onFormChange: (form: ConnectionForm) => void;
  onConnect: (sample: boolean) => void;
  onUpdated?: () => void;
}

function ProductEditor({
  row,
  onUpdated,
  busy,
  branch,
}: {
  branch: string;
  row: Record<string, string | null>;
  onUpdated: () => void;
  busy: boolean;
}) {
  const [price, setPrice] = useState(row.price ?? '');
  const [stock, setStock] = useState(row.stock ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  async function save() {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await api('/sample/products/update', {
        branch,
        id: Number(row.id),
        price,
        stock: Number(stock),
        expectedPrice: row.price,
        expectedStock: Number(row.stock),
      });
      setSaved(true);
      onUpdated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="connection-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <b>
        {row.name} (ID {row.id})
      </b>
      <label>
        Price
        <input
          required
          type="number"
          min="0"
          max="99999999.99"
          step="0.01"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <label>
        Stock
        <input
          required
          type="number"
          min="0"
          max="1000000"
          step="1"
          value={stock}
          onChange={(e) => {
            setStock(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <button className="secondary" disabled={busy || saving || saved}>
        <Save size={15} />
        {saving ? 'Saving…' : saved ? 'Saved' : 'Update product'}
      </button>
      {error && (
        <p className="alert error" role="alert">
          {error}
        </p>
      )}
      {saved && <p className="muted">Saved. Review Changes and create a commit.</p>}
    </form>
  );
}
export default function ConnectionsPage({
  workspace,
  busy,
  onConnect,
  onUpdated,
}: ConnectionsPageProps) {
  const rows = workspace?.snapshot.tables.find((table) => table.name === 'products')?.rows ?? [];
  return (
    <div className="two-col">
      <section className="panel padded">
        <div className="section-icon">
          <Database size={22} />
        </div>
        <h2>Private sample database</h2>
        <p className="muted">
          Create or reconnect your account-owned PostgreSQL workspace. Each account receives a fresh
          synthetic dataset, independent from other users.
        </p>
        <button className="primary" disabled={busy} onClick={() => onConnect(true)}>
          {workspace ? 'Reconnect workspace' : 'Create sample workspace'}
          <ArrowRight size={16} />
        </button>
        <hr />
        <h3>Connection status</h3>
        <p>{workspace ? `${workspace.project.name} · ${workspace.branch}` : 'Not connected'}</p>
        <p className="muted">
          <ShieldCheck size={16} /> Custom external database connections are disabled in this
          release.
        </p>
      </section>
      <section className="panel padded">
        <h2>Sample product editor</h2>
        <p className="muted">
          Make real changes on the active branch. These changes are visible in the snapshot engine
          and audit log when capture is enabled.
        </p>
        {rows.length ? (
          rows.map((row) => (
            <div key={`${workspace?.branch}:${row.id}:${row.price}:${row.stock}`}>
              <ProductEditor
                branch={workspace?.branch ?? 'main'}
                row={row}
                busy={busy}
                onUpdated={onUpdated ?? (() => {})}
              />
              <hr />
            </div>
          ))
        ) : (
          <p className="muted">Connect a sample workspace to edit its products.</p>
        )}
      </section>
    </div>
  );
}
