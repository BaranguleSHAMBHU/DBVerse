export interface AuditTable {
  name: string;
  supported: boolean;
  tracked: boolean;
  collision: boolean;
}

export interface AuditEvent {
  id: string;
  database_name: string;
  schema_name: string;
  table_name: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  transaction_id: string;
  occurred_at: string;
  database_user: string;
  application_name: string;
  primary_key_columns: string[];
  before_key: string | null;
  after_key: string | null;
  before_json: string | null;
  after_json: string | null;
  changed_fields: string[];
}

export interface ActivityResponse {
  supported: boolean;
  installed: boolean;
  branch: string;
  database: string;
  tables: AuditTable[];
  events: AuditEvent[];
}
