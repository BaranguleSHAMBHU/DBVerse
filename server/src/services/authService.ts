import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { metadataPool } from '../database/database.js';
import { HttpError } from './httpError.js';
import { hashPassword, verifyPassword } from './authCrypto.js';

export { HttpError } from './httpError.js';

const sessionHours = 24 * 7;
const accountLimit = 25;
const dummySalt = randomBytes(16).toString('hex');
export interface Account {
  id: string;
  name: string;
  email: string;
}
interface AccountRecord extends Account {
  password_hash: string;
}

export async function initializeAuth() {
  await metadataPool.query(`
    CREATE TABLE IF NOT EXISTS dbverse_users (
      id uuid PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
      password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS dbverse_sessions (
      token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES dbverse_users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
    );
    CREATE INDEX IF NOT EXISTS dbverse_sessions_user ON dbverse_sessions(user_id);
    CREATE TABLE IF NOT EXISTS dbverse_user_workspaces (
      user_id uuid PRIMARY KEY REFERENCES dbverse_users(id),
      project_id text UNIQUE NOT NULL, database_name text UNIQUE NOT NULL,
      active_branch text NOT NULL DEFAULT 'main',
      FOREIGN KEY (project_id, active_branch) REFERENCES branches(project_id, name)
    );
  `);
  await metadataPool.query('DELETE FROM dbverse_sessions WHERE expires_at <= now()');
}

export function normalizeEmail(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError(400, 'Enter a valid email address.');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  return email;
}

function passwordInput(value: unknown, registration: boolean): string {
  if (
    typeof value !== 'string' ||
    value.length > 128 ||
    (registration && value.length < 12) ||
    !value.length
  ) {
    throw new HttpError(
      400,
      registration ? 'Use a password of 12–128 characters.' : 'Enter your email and password.'
    );
  }
  return value;
}
function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function createSession(user: Account) {
  const token = randomBytes(32).toString('hex');
  const client = await metadataPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM dbverse_users WHERE id=$1 FOR UPDATE', [user.id]);
    await client.query('DELETE FROM dbverse_sessions WHERE expires_at <= now()');
    // Keep at most five active sessions per account.
    await client.query(
      `DELETE FROM dbverse_sessions WHERE token_hash IN (
      SELECT token_hash FROM dbverse_sessions WHERE user_id=$1 ORDER BY created_at DESC OFFSET 4)`,
      [user.id]
    );
    await client.query(
      `INSERT INTO dbverse_sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+($3::integer * interval '1 hour'))`,
      [tokenHash(token), user.id, sessionHours]
    );
    await client.query('COMMIT');
    return { user, token, maxAge: sessionHours * 3600000 };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function register(input: Record<string, unknown>) {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PUBLIC_REGISTRATION !== 'true') {
    throw new HttpError(403, 'Registration is currently closed.');
  }
  const email = normalizeEmail(input.email);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 60 || /[\x00-\x1f\x7f]/.test(name))
    throw new HttpError(400, 'Enter a name of 1–60 characters.');
  const password = passwordInput(input.password, true);
  const passwordHash = await hashPassword(password);
  const user: Account = { id: randomUUID(), name, email };
  const client = await metadataPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE dbverse_users IN SHARE ROW EXCLUSIVE MODE');
    const count = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM dbverse_users'
    );
    if (Number(count.rows[0].count) >= accountLimit)
      throw new HttpError(409, 'Account capacity reached. Contact the administrator.');
    await client.query(
      'INSERT INTO dbverse_users(id,name,email,password_hash) VALUES($1,$2,$3,$4)',
      [user.id, name, email, passwordHash]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if ((error as { code?: string }).code === '23505')
      throw new HttpError(409, 'Unable to register with this email. Try signing in.');
    throw error;
  } finally {
    client.release();
  }
  return createSession(user);
}

export async function login(input: Record<string, unknown>) {
  const email = normalizeEmail(input.email);
  const password = passwordInput(input.password, false);
  const result = await metadataPool.query<AccountRecord>(
    'SELECT id,name,email,password_hash FROM dbverse_users WHERE email=$1',
    [email]
  );
  const record = result.rows[0];
  const valid = await verifyPassword(
    password,
    record?.password_hash ?? `${dummySalt}:${'0'.repeat(128)}`
  );
  if (!record || !valid) throw new HttpError(401, 'Invalid email or password.');
  return createSession({ id: record.id, name: record.name, email: record.email });
}

export async function sessionUser(token: string | undefined): Promise<Account> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new HttpError(401, 'Please sign in.');
  const result = await metadataPool.query<Account>(
    `SELECT u.id,u.name,u.email FROM dbverse_users u
    JOIN dbverse_sessions s ON s.user_id=u.id WHERE s.token_hash=$1 AND s.expires_at>now()`,
    [tokenHash(token)]
  );
  if (!result.rows[0]) throw new HttpError(401, 'Your session has expired. Please sign in.');
  return result.rows[0];
}
export async function logout(token: string | undefined) {
  if (token && /^[a-f0-9]{64}$/.test(token))
    await metadataPool.query('DELETE FROM dbverse_sessions WHERE token_hash=$1', [
      tokenHash(token),
    ]);
}
