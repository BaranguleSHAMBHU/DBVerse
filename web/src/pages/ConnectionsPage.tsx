import { ArrowRight, Database, Terminal, Unplug } from 'lucide-react';
import type { Workspace } from '../types/database';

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
}

const fieldLabels: Record<keyof ConnectionForm, string> = {
  host: 'Host',
  port: 'Port',
  database: 'Database name',
  user: 'Username',
  password: 'Password',
  schema: 'Schema',
};

export default function ConnectionsPage({
  workspace,
  form,
  busy,
  onFormChange,
  onConnect,
}: ConnectionsPageProps) {
  return (
    <div className="two-col">
      <section className="panel padded">
        <div className="section-icon">
          <Database size={22} />
        </div>
        <h2>PostgreSQL connection</h2>
        <p className="muted">
          Connect a development database using its credentials. Passwords are held in backend memory
          only.
        </p>
        <form
          className="connection-form"
          onSubmit={(event) => {
            event.preventDefault();
            onConnect(false);
          }}
        >
          {(Object.keys(fieldLabels) as (keyof ConnectionForm)[]).map((field) => (
            <label key={field}>
              {fieldLabels[field]}
              <input
                required={field !== 'password'}
                type={field === 'password' ? 'password' : 'text'}
                value={form[field]}
                onChange={(event) => onFormChange({ ...form, [field]: event.target.value })}
                autoComplete={field === 'password' ? 'new-password' : 'off'}
              />
            </label>
          ))}
          <button className="primary" disabled={busy}>
            <Unplug size={17} />
            Connect database
          </button>
        </form>
      </section>
      <section className="panel padded">
        <div className="section-icon">
          <Terminal size={22} />
        </div>
        <h2>Sample workspace</h2>
        <p className="muted">
          A real PostgreSQL database with customers, products, orders and order items. Start Docker
          Compose first.
        </p>
        <button className="secondary" disabled={busy} onClick={() => onConnect(true)}>
          Connect shop_demo <ArrowRight size={16} />
        </button>
        <hr />
        <h3>Connection status</h3>
        <p className="muted">
          {workspace
            ? `${workspace.project.name} · ${workspace.project.host}`
            : 'No database connected'}
        </p>
        <p className="small muted">Development only. Do not connect production databases.</p>
      </section>
    </div>
  );
}
