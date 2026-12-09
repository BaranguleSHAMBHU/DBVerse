import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type FormEvent,
} from 'react';
import { Database, GitBranch, ShieldCheck, LogOut } from 'lucide-react';
import { api, ApiError } from '../services/api';
import './auth.css';

export interface Account {
  id: string;
  name: string;
  email: string;
}
interface AuthContextValue {
  user: Account;
  signOut: () => Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthGate is required.');
  return value;
}

export function AccountProfile() {
  const { user, signOut } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    setError('');
    try {
      await signOut();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign-out failed.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="account-profile">
      <div className="profile">
        <div className="avatar">{user.name.slice(0, 2).toUpperCase()}</div>
        <div className="grow account-identity">
          <b>{user.name}</b>
          <small>{user.email}</small>
        </div>
      </div>
      <button type="button" className="account-logout" disabled={busy} onClick={logout}>
        <LogOut size={15} />
        {busy ? 'Signing out…' : 'Sign out'}
      </button>
      {error && (
        <p role="alert" className="account-error">
          {error}
        </p>
      )}
    </div>
  );
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Account | null>(null);
  const [checking, setChecking] = useState(true);
  const [connectionError, setConnectionError] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function checkSession() {
    setChecking(true);
    setConnectionError('');
    try {
      setUser((await api<{ user: Account }>('/auth/me')).user);
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.status === 401))
        setConnectionError('Cannot verify your session. Check the server connection.');
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    void checkSession();
    const expired = () => {
      setUser(null);
      setPassword('');
      setConfirm('');
      setError('Your session expired. Sign in again.');
    };
    window.addEventListener('dbverse:session-expired', expired);
    return () => window.removeEventListener('dbverse:session-expired', expired);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (mode === 'register' && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const result = await api<{ user: Account }>(
        `/auth/${mode}`,
        mode === 'register' ? { name, email, password } : { email, password }
      );
      setPassword('');
      setConfirm('');
      setUser(result.user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  }
  async function signOut() {
    await api('/auth/logout', {});
    setUser(null);
    setPassword('');
    setConfirm('');
    setError('');
    setMode('login');
  }
  if (checking || connectionError)
    return (
      <div className="auth-loading">
        <Database size={32} />
        <h2>DBVerse</h2>
        <p>{checking ? 'Checking your session…' : connectionError}</p>
        {connectionError && (
          <button className="primary" onClick={checkSession}>
            Retry
          </button>
        )}
      </div>
    );
  if (user)
    return (
      <AuthContext.Provider key={user.id} value={{ user, signOut }}>
        {children}
      </AuthContext.Provider>
    );
  return (
    <div className="auth-shell">
      <section className="auth-hero">
        <div className="auth-brand">
          <Database size={28} /> db<span>verse</span>
        </div>
        <div>
          <p className="auth-eyebrow">RELATIONAL DATABASE VERSION CONTROL</p>
          <h1>
            Your data.
            <br />
            Your history.
            <br />
            Your workspace.
          </h1>
          <p>
            Version real PostgreSQL databases, inspect changes, recover deleted records and merge
            independent branches.
          </p>
          <div className="auth-feature">
            <GitBranch size={19} /> Independent development branches
          </div>
          <div className="auth-feature">
            <ShieldCheck size={19} /> Private account-owned sample databases
          </div>
        </div>
        <small>DBVerse · Academic research prototype</small>
      </section>
      <section className="auth-main">
        <form className="auth-form" onSubmit={submit}>
          <p className="auth-eyebrow">YOUR PRIVATE WORKSPACE</p>
          <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
          <p className="muted">
            {mode === 'login'
              ? 'Sign in to continue working with your database.'
              : 'Start with a fresh, private PostgreSQL sample database.'}
          </p>
          {error && (
            <p className="alert error" role="alert">
              {error}
            </p>
          )}
          {mode === 'register' && (
            <label>
              Full name
              <input
                required
                maxLength={60}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          <label>
            Email address
            <input
              required
              type="email"
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              minLength={mode === 'register' ? 12 : 1}
              maxLength={128}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {mode === 'register' && (
            <>
              <small className="muted">Use at least 12 characters. Do not reuse a password.</small>
              <label>
                Confirm password
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                />
              </label>
            </>
          )}
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          <p className="auth-switch">
            {mode === 'login' ? 'New to DBVerse?' : 'Already registered?'}{' '}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError('');
                setPassword('');
                setConfirm('');
              }}
            >
              {mode === 'login' ? 'Create account' : 'Sign in'}
            </button>
          </p>
          <small className="muted">
            Use synthetic data only. Email verification and password recovery are not yet available.
          </small>
        </form>
      </section>
    </div>
  );
}
