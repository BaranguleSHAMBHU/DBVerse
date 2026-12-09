import { requireWorkspace, workspaceState } from './connectionService.js';
import {
  auditInstalled,
  initializeAudit,
  installAuditTriggers,
  listAuditEvents,
  listAuditTables,
} from '../repositories/auditRepository.js';

export async function getActivity() {
  const { pool, project } = requireWorkspace();
  const branch = workspaceState.activeBranch;

  // Do not install or expose full-row logging on arbitrary external databases.
  if (!workspaceState.demoWorkspace || project.schema !== 'public') {
    return {
      supported: false,
      installed: false,
      branch,
      database: project.name,
      tables: [],
      events: [],
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const database = (await client.query<{ name: string }>('SELECT current_database() AS name'))
      .rows[0].name;
    const installed = await auditInstalled(client);
    const tables = await listAuditTables(client, project.schema);
    const events = installed ? await listAuditEvents(client, project.schema) : [];
    await client.query('COMMIT');
    return { supported: true, installed, branch, database, tables, events };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function enableActivity() {
  const { pool, project } = requireWorkspace();
  if (!workspaceState.demoWorkspace || project.schema !== 'public') {
    throw new Error(
      'Audit capture is restricted to the local sample workspace and its public schema.'
    );
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '5s'");
    await initializeAudit(client);
    await installAuditTriggers(client, project.schema);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  return getActivity();
}
