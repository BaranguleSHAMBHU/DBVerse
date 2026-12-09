import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { commitHash, diff, canonical, type Snapshot } from '../engine.js';
import { mergeSnapshots } from '../services/mergeEngine.js';
import { orderRecovery } from '../services/recoveryPlanner.js';

const SIZES = [100, 1000, 5000, 10000];
const PERCENTAGES = [1, 5, 10, 25];
const WARMUPS = 2;
const REPETITIONS = 7;
const algorithmsOnly = process.argv.includes('--algorithms-only');
const runId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
const output = path.join(
  fileURLToPath(new URL('../../../../evidence/phase-7/', import.meta.url)),
  runId
);

interface Workload {
  experiment: string;
  rows: number;
  affected: number;
  scenario: string;
  calls_per_trial: number;
}
interface Measurement extends Workload {
  trial: number;
  ms: number;
  verified: boolean;
}
const measurements: Measurement[] = [];
const payloadSizes: { rows: number; json_bytes: number }[] = [];
let databaseVersion: string | null = null;
let temporaryDatabase: string | null = null;
let cleanupWarning: string | null = null;

function workload(
  experiment: string,
  rows: number,
  affected: number,
  scenario: string,
  calls = 1
): Workload {
  return { experiment, rows, affected, scenario, calls_per_trial: calls };
}
function record(w: Workload, trial: number, elapsed: number) {
  if (trial > 0)
    measurements.push({ ...w, trial, ms: elapsed / w.calls_per_trial, verified: true });
}
function measure<T>(w: Workload, operation: () => T, verify: (value: T) => void) {
  for (let trial = 1 - WARMUPS; trial <= REPETITIONS; trial++) {
    let result!: T;
    const start = performance.now();
    for (let i = 0; i < w.calls_per_trial; i++) result = operation();
    const elapsed = performance.now() - start;
    verify(result); // correctness checks are outside the measured interval
    record(w, trial, elapsed);
  }
}
function syntheticSnapshot(size: number): Snapshot {
  return {
    schema: 'public',
    tables: [
      {
        name: 'benchmark_items',
        primaryKey: ['id'],
        constraints: ['benchmark_items_pkey: PRIMARY KEY (id)'],
        columns: [
          { name: 'id', type: 'integer', nullable: false, default: null },
          { name: 'price', type: 'integer', nullable: false, default: null },
          { name: 'stock', type: 'integer', nullable: false, default: null },
        ],
        rows: Array.from({ length: size }, (_, i) => ({
          id: String(i + 1),
          price: '100',
          stock: '100',
        })),
      },
    ],
  };
}
function runAlgorithms() {
  for (const size of SIZES) {
    const base = syntheticSnapshot(size);
    payloadSizes.push({ rows: size, json_bytes: Buffer.byteLength(JSON.stringify(base), 'utf8') });
    const hashInput = {
      project_id: 'benchmark',
      parent_id: null,
      message: 'Benchmark',
      author: 'benchmark',
      created_at: '2026-01-01T00:00:00.000Z',
      snapshot: base,
      changes: [],
    };
    const expectedHash = commitHash(hashInput);
    measure(
      workload('commit_hash', size, 0, 'baseline_empty_changes'),
      () => commitHash(hashInput),
      (result) => assert.equal(result, expectedHash)
    );
    for (const percent of PERCENTAGES) {
      const changed = Math.round((size * percent) / 100);
      const target = structuredClone(base);
      const compatible = structuredClone(base);
      const conflicting = structuredClone(base);
      for (let i = 0; i < changed; i++) {
        target.tables[0].rows[i].price = '110';
        compatible.tables[0].rows[i].stock = '90';
        conflicting.tables[0].rows[i].price = '120';
      }
      measure(
        workload('diff', size, changed, `${percent}%_updates`),
        () => diff(base, target),
        (result) => {
          assert.equal(result.length, changed);
          assert.ok(
            result.every(
              (change) => change.kind === 'UPDATE' && canonical(change.fields) === '["price"]'
            )
          );
        }
      );
      measure(
        workload('merge', size, changed, `${percent}%_compatible`),
        () => mergeSnapshots(base, target, compatible),
        (result) => {
          assert.equal(result.conflicts.length, 0);
          assert.equal(result.snapshot.tables[0].rows.length, size);
          for (const row of result.snapshot.tables[0].rows) {
            const affected = Number(row.id) <= changed;
            assert.equal(row.price, affected ? '110' : '100');
            assert.equal(row.stock, affected ? '90' : '100');
          }
        }
      );
      measure(
        workload('merge', size, changed, `${percent}%_conflicting`),
        () => mergeSnapshots(base, target, conflicting),
        (result) => {
          assert.equal(result.conflicts.length, changed);
          assert.equal(result.unresolved.length, changed);
        }
      );
    }
    console.log(`Algorithm workloads verified: ${size} rows`);
  }
  for (const size of [1, 5, 10, 25, 50]) {
    const nodes = Array.from({ length: size }, (_, i) => ({
      id: String(i),
      dependsOn: i ? [String(i - 1)] : [],
    }));
    const expected = nodes.map((node) => node.id);
    measure(
      workload('recovery_order', size, size, 'linear_chain', 100),
      () => orderRecovery(nodes),
      (result) => assert.deepEqual(result, expected)
    );
  }
}

async function runDatabase() {
  // Never use the configured application database as the benchmark target.
  if (process.env.NODE_ENV === 'production') throw new Error('Benchmark is development-only.');
  const { config, createTargetPool, quoteIdentifier } = await import('../database/database.js');
  if (process.env.NODE_ENV === 'production') throw new Error('Benchmark is development-only.');
  const { captureSnapshotWithClient } = await import('../services/snapshotService.js');
  const { initializeAudit, installAuditTriggers } = await import(
    '../repositories/auditRepository.js'
  );
  const url = new URL(config.demoUrl);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.port !== '5434') {
    throw new Error('Refusing to run: expected local Docker target at localhost:5434.');
  }
  url.pathname = '/postgres';
  const admin = createTargetPool(url.toString());
  const name = 'dbv_bench_' + randomUUID().replaceAll('-', '');
  const quoted = quoteIdentifier(name);
  let created = false;
  let pool: pg.Pool | undefined;
  let client: pg.PoolClient | undefined;
  try {
    await admin.query(`CREATE DATABASE ${quoted} TEMPLATE template0`);
    created = true;
    temporaryDatabase = name;
    url.pathname = '/' + name;
    pool = createTargetPool(url.toString());
    client = await pool.connect();
    const version = await client.query<{ version: string }>('SELECT version()');
    databaseVersion = version.rows[0].version;
    await client.query(
      'CREATE TABLE public.benchmark_items (id integer PRIMARY KEY, price integer NOT NULL, stock integer NOT NULL)'
    );
    const db = client;
    async function seed(size: number) {
      await db.query('TRUNCATE public.benchmark_items');
      await db.query(
        'INSERT INTO public.benchmark_items SELECT i,100,100 FROM generate_series(1,$1::integer) AS i',
        [size]
      );
      await db.query('ANALYZE public.benchmark_items');
    }
    for (const size of SIZES) {
      await seed(size);
      const w = workload('snapshot', size, 0, 'repeatable_read');
      for (let trial = 1 - WARMUPS; trial <= REPETITIONS; trial++) {
        const start = performance.now();
        await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        let snapshot: Snapshot;
        try {
          snapshot = await captureSnapshotWithClient(db, 'public');
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK').catch(() => {});
          throw error;
        }
        const elapsed = performance.now() - start;
        assert.equal(snapshot.tables.length, 1);
        assert.equal(snapshot.tables[0].rows.length, size);
        assert.ok(
          snapshot.tables[0].rows.every((row) => row.price === '100' && row.stock === '100')
        );
        record(w, trial, elapsed);
      }
      console.log(`PostgreSQL snapshot workloads verified: ${size} rows`);
    }
    await db.query('BEGIN');
    try {
      await initializeAudit(db);
      await installAuditTriggers(db, 'public');
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    }
    for (const size of [100, 1000]) {
      await db.query('ALTER TABLE public.benchmark_items DISABLE TRIGGER dbverse_capture_row');
      await seed(size);
      for (let trial = 1 - WARMUPS; trial <= REPETITIONS; trial++) {
        // Alternate ordering to reduce systematic warm-cache/order effects.
        const modes = trial % 2 === 0 ? [true, false] : [false, true];
        for (const enabled of modes) {
          await db.query('ALTER TABLE public.benchmark_items DISABLE TRIGGER dbverse_capture_row');
          await db.query('UPDATE public.benchmark_items SET stock=100');
          await db.query('TRUNCATE dbverse_audit.row_events RESTART IDENTITY');
          if (enabled)
            await db.query('ALTER TABLE public.benchmark_items ENABLE TRIGGER dbverse_capture_row');
          const start = performance.now();
          const result = await db.query('UPDATE public.benchmark_items SET stock=stock+1');
          const elapsed = performance.now() - start; // autocommit UPDATE, including trigger writes
          assert.equal(result.rowCount, size);
          const count = await db.query<{ count: number }>(
            'SELECT count(*)::int AS count FROM dbverse_audit.row_events'
          );
          assert.equal(count.rows[0].count, enabled ? size : 0);
          record(
            workload('audit_update', size, size, enabled ? 'trigger_on' : 'trigger_off'),
            trial,
            elapsed
          );
        }
      }
      console.log(`Audit UPDATE workloads verified: ${size} rows`);
    }
  } finally {
    if (client) client.release();
    try {
      if (pool) await pool.end();
    } finally {
      try {
        if (created) await admin.query(`DROP DATABASE ${quoted}`);
      } catch {
        cleanupWarning = `Temporary benchmark database remains: ${name}`;
        console.error(cleanupWarning);
      } finally {
        await admin.end();
      }
    }
  }
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function summarize() {
  const groups = new Map<string, Measurement[]>();
  for (const row of measurements) {
    const key = JSON.stringify([row.experiment, row.rows, row.affected, row.scenario]);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => {
    const { experiment, rows, affected, scenario, calls_per_trial } = group[0];
    const values = group.map((row) => row.ms);
    return {
      experiment,
      rows,
      affected,
      scenario,
      calls_per_trial,
      trials: group.length,
      median_ms: median(values),
      min_ms: Math.min(...values),
      max_ms: Math.max(...values),
    };
  });
}
function csv<T extends object>(rows: T[]) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]);
  const quote = (value: unknown) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
  return (
    [
      columns.join(','),
      ...rows.map((row) =>
        columns.map((column) => quote((row as Record<string, unknown>)[column])).join(',')
      ),
    ].join('\n') + '\n'
  );
}
function gitRevision() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}
function gitDirty() {
  try {
    return (
      execFileSync('git', ['status', '--porcelain'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim().length > 0
    );
  } catch {
    return null;
  }
}
async function main() {
  await mkdir(output, { recursive: true });
  let failure: string | null = null;
  try {
    runAlgorithms();
    if (!algorithmsOnly) await runDatabase();
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
    console.error(failure);
    process.exitCode = 1;
  } finally {
    const summary = summarize();
    const auditOverhead = [100, 1000].flatMap((rows) => {
      const off = summary.find(
        (r) => r.experiment === 'audit_update' && r.rows === rows && r.scenario === 'trigger_off'
      );
      const on = summary.find(
        (r) => r.experiment === 'audit_update' && r.rows === rows && r.scenario === 'trigger_on'
      );
      if (
        !off ||
        !on ||
        off.trials !== REPETITIONS ||
        on.trials !== REPETITIONS ||
        off.median_ms <= 0
      )
        return [];
      return [
        {
          rows,
          off_median_ms: off.median_ms,
          on_median_ms: on.median_ms,
          overhead_percent: (on.median_ms / off.median_ms - 1) * 100,
        },
      ];
    });
    await writeFile(path.join(output, 'raw.csv'), csv(measurements));
    await writeFile(path.join(output, 'summary.csv'), csv(summary));
    await writeFile(path.join(output, 'snapshot_payload_bytes.csv'), csv(payloadSizes));
    await writeFile(path.join(output, 'audit_overhead.csv'), csv(auditOverhead));
    await writeFile(
      path.join(output, 'run.json'),
      JSON.stringify(
        {
          runId,
          status: failure ? 'failed' : cleanupWarning ? 'cleanup_warning' : 'completed',
          failure,
          cleanupWarning,
          algorithmsOnly,
          gitRevision: gitRevision(),
          gitDirty: gitDirty(),
          node: process.version,
          platform: os.platform(),
          release: os.release(),
          cpu: os.cpus()[0]?.model,
          logicalCpus: os.cpus().length,
          memoryBytes: os.totalmem(),
          databaseVersion,
          temporaryDatabase,
          warmups: WARMUPS,
          repetitions: REPETITIONS,
          recordedTrials: measurements.length,
          scope:
            'Single-process algorithm timings and local PostgreSQL snapshot/audit timings; excludes HTTP, full commit persistence, full recovery execution and full merge execution.',
        },
        null,
        2
      )
    );
    console.log(`Results: ${output}`);
    if (cleanupWarning) process.exitCode = 1;
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
