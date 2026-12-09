import { ArrowRight, Database } from 'lucide-react';

interface EmptyWorkspaceProps {
  onConnect: () => void;
}

export default function EmptyWorkspace({ onConnect }: EmptyWorkspaceProps) {
  return (
    <section className="panel empty">
      <Database size={35} />

      <h3>Connect your first database</h3>

      <p>Use a sample workspace or your own development PostgreSQL database.</p>

      <button className="primary" onClick={onConnect}>
        Connect database
        <ArrowRight size={15} />
      </button>
    </section>
  );
}
