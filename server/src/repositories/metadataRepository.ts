import type pg from 'pg';
import { metadataPool } from '../database/database.js';
import type { Change, Snapshot } from '../engine.js';

export interface Branch {
  name: string;
  database_name: string;
  head_id: string | null;
  created_at: Date | string;
}

export interface CommitRecord {
  id: string;
  project_id: string;
  parent_id: string | null;
  merge_parent_id?: string | null;
  message: string;
  author: string;
  created_at: Date | string;
  snapshot: Snapshot;
  changes: Change[];
  summary: Record<Change['kind'], number>;
}

type CommitSummary = Pick<
  CommitRecord,
  'id' | 'parent_id' | 'merge_parent_id' | 'message' | 'author' | 'created_at' | 'summary'
>;

export async function ensureMainBranch(projectId: string, database: string) {
  await metadataPool.query(
    `INSERT INTO branches(project_id, name, database_name, head_id)
     VALUES($1, 'main', $2, (SELECT id FROM commits WHERE project_id=$1 ORDER BY seq DESC LIMIT 1))
     ON CONFLICT(project_id, name) DO NOTHING`,
    [projectId, database]
  );
}

export async function listBranches(projectId: string): Promise<Branch[]> {
  const result = await metadataPool.query<Branch>(
    `SELECT name, database_name, head_id, created_at FROM branches
     WHERE project_id=$1 ORDER BY CASE WHEN name='main' THEN 0 ELSE 1 END, created_at`,
    [projectId]
  );
  return result.rows;
}

export async function getHead(
  projectId: string,
  branch: string,
  connection: pg.Pool | pg.PoolClient = metadataPool
): Promise<CommitRecord | undefined> {
  const result = await connection.query<CommitRecord>(
    `SELECT c.* FROM commits c JOIN branches b ON b.head_id=c.id
     WHERE b.project_id=$1 AND b.name=$2`,
    [projectId, branch]
  );
  return result.rows[0];
}

export async function listHistory(projectId: string, branch: string): Promise<CommitSummary[]> {
  const result = await metadataPool.query<CommitSummary>(
    `WITH RECURSIVE lineage AS (
       SELECT c.* FROM commits c JOIN branches b ON b.head_id=c.id
       WHERE b.project_id=$1 AND b.name=$2
       UNION
       SELECT c.* FROM commits c JOIN lineage l ON (c.id=l.parent_id OR c.id=l.merge_parent_id) WHERE c.project_id=$1
     ) SELECT id, parent_id, merge_parent_id, message, author, created_at, summary FROM lineage ORDER BY seq DESC`,
    [projectId, branch]
  );
  return result.rows;
}

export async function listVersions(projectId: string): Promise<CommitSummary[]> {
  const result = await metadataPool.query<CommitSummary>(
    `SELECT id, parent_id, merge_parent_id, message, author, created_at, summary
     FROM commits WHERE project_id=$1 ORDER BY seq DESC`,
    [projectId]
  );
  return result.rows;
}

export async function getSnapshots(projectId: string, ids: string[]) {
  const result = await metadataPool.query<Pick<CommitRecord, 'id' | 'snapshot'>>(
    'SELECT id, snapshot FROM commits WHERE project_id=$1 AND id=ANY($2::text[])',
    [projectId, ids]
  );
  return result.rows;
}

export async function listCommitRecords(projectId: string): Promise<CommitRecord[]> {
  const result = await metadataPool.query<CommitRecord>(
    'SELECT * FROM commits WHERE project_id=$1 ORDER BY seq',
    [projectId]
  );
  return result.rows;
}

export async function insertCommit(
  connection: pg.PoolClient,
  commit: CommitRecord,
  branch: string
) {
  await connection.query(
    `INSERT INTO commits(id, project_id, parent_id, message, author, created_at, snapshot, changes, summary, merge_parent_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      commit.id,
      commit.project_id,
      commit.parent_id,
      commit.message,
      commit.author,
      commit.created_at,
      JSON.stringify(commit.snapshot),
      JSON.stringify(commit.changes),
      JSON.stringify(commit.summary),
      commit.merge_parent_id ?? null,
    ]
  );
  await connection.query('UPDATE branches SET head_id=$1 WHERE project_id=$2 AND name=$3', [
    commit.id,
    commit.project_id,
    branch,
  ]);
}

export async function insertBranch(
  projectId: string,
  name: string,
  database: string,
  headId: string
) {
  await metadataPool.query(
    'INSERT INTO branches(project_id, name, database_name, head_id) VALUES($1,$2,$3,$4)',
    [projectId, name, database, headId]
  );
}
