import { RefreshCw, Table2 } from 'lucide-react';
import EmptyWorkspace from '../components/EmptyWorkspace';
import type { Workspace } from '../types/database';

interface ExplorerPageProps {
  workspace: Workspace | null;
  selected: string;
  tab: string;
  busy: boolean;
  onSelect: (name: string) => void;
  onTabChange: (tab: string) => void;
  onRefresh: () => void;
  onConnect: () => void;
}

function formatValue(value: unknown): string {
  if (value === null) return 'NULL';
  if (value === undefined) return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export default function ExplorerPage({
  workspace,
  selected,
  tab,
  busy,
  onSelect,
  onTabChange,
  onRefresh,
  onConnect,
}: ExplorerPageProps) {
  if (!workspace) return <EmptyWorkspace onConnect={onConnect} />;

  const tables = workspace.snapshot.tables;
  const current = tables.find((table) => table.name === selected);

  return (
    <div className="explorer">
      <section className="panel table-nav">
        <div className="panel-heading">
          <h3>Tables</h3>
          <span className="muted small">{tables.length}</span>
        </div>
        {tables.map((table) => (
          <button
            className={selected === table.name ? 'selected' : ''}
            key={table.name}
            onClick={() => onSelect(table.name)}
          >
            <Table2 size={16} />
            {table.name}
            <span>{table.rows.length}</span>
          </button>
        ))}
      </section>
      <section className="panel table-content">
        {!current ? (
          <div className="empty">
            <Table2 size={28} />
            <h3>No table selected</h3>
            <p>Select a supported table to inspect its contents.</p>
          </div>
        ) : (
          <>
            <div className="panel-heading">
              <div>
                <h3>{current.name}</h3>
                <p>
                  {current.rows.length} records · {current.columns.length} columns
                </p>
              </div>
              <button className="secondary" disabled={busy} onClick={onRefresh}>
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
            <div className="tabs">
              {['Data', 'Schema', 'Constraints'].map((name) => (
                <button
                  key={name}
                  className={tab === name ? 'selected' : ''}
                  onClick={() => onTabChange(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="table-scroll">
              {tab === 'Data' ? (
                <table>
                  <thead>
                    <tr>
                      {current.columns.map((column) => (
                        <th key={column.name}>
                          {column.name}
                          {current.primaryKey.includes(column.name) && (
                            <span className="pk">PK</span>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {current.rows.slice(0, 200).map((row, index) => (
                      <tr key={index}>
                        {current.columns.map((column) => (
                          <td key={column.name}>{formatValue(row[column.name])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : tab === 'Schema' ? (
                <table>
                  <thead>
                    <tr>
                      <th>Column</th>
                      <th>Type</th>
                      <th>Nullable</th>
                      <th>Default</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.columns.map((column) => (
                      <tr key={column.name}>
                        <td>{column.name}</td>
                        <td>
                          <code>{column.type}</code>
                        </td>
                        <td>{column.nullable ? 'Yes' : 'No'}</td>
                        <td>{formatValue(column.default)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="padded">
                  {current.constraints.map((constraint) => (
                    <p key={constraint}>
                      <code>{constraint}</code>
                    </p>
                  ))}
                </div>
              )}
            </div>
            <div className="table-footer">
              {tab === 'Data'
                ? `Showing ${Math.min(current.rows.length, 200)} of ${current.rows.length} records`
                : 'Supported PostgreSQL metadata'}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
