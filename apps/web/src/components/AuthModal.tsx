import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { AuthUser } from '../types';
import { ApiError } from '../hooks/useApi';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (token: string, user: AuthUser) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('fan@krikbuzz.dev');
  const [password, setPassword] = useState('Fan@12345');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (open) {
      setMode('login');
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const apiBase = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
      const endpoint = mode === 'login' ? `${apiBase}/api/auth/login` : `${apiBase}/api/auth/signup`;
      const body = mode === 'login' ? { email, password } : { email, password, name };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; message?: string; error?: string };
      if (!res.ok || !data.token || !data.user) {
        throw new ApiError(res.status, data.error ?? 'auth_error', data.message ?? data.error ?? 'Authentication failed.');
      }
      onSuccess(data.token, data.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-charcoal/40 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-parchment border border-sandstone shadow-elevated p-6 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 p-1.5 rounded-lg text-taupe hover:text-charcoal hover:bg-sand transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <h2 id="auth-modal-title" className="font-display text-xl font-bold text-charcoal">
          {mode === 'login' ? 'Sign in to Krikbuzz' : 'Create a fan account'}
        </h2>
        <p className="text-xs text-taupe mt-1">
          Predict overs, join live chat, and ask grounded AI questions.
        </p>

        <div className="grid grid-cols-2 gap-1 bg-sand p-1 rounded-lg border border-sandstone mt-4">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`py-1.5 text-xs font-bold rounded-md transition-colors ${
              mode === 'login' ? 'bg-parchment text-charcoal shadow-sm' : 'text-taupe'
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`py-1.5 text-xs font-bold rounded-md transition-colors ${
              mode === 'signup' ? 'bg-parchment text-charcoal shadow-sm' : 'text-taupe'
            }`}
          >
            Sign up
          </button>
        </div>

        <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-3">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1">Display Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full rounded-lg bg-sand/70 border border-sandstone px-3 py-2 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-terracotta"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-charcoal mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg bg-sand/70 border border-sandstone px-3 py-2 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-charcoal mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg bg-sand/70 border border-sandstone px-3 py-2 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-terracotta"
            />
          </div>

          {error && (
            <div className="text-xs text-terracotta bg-sand border border-terracotta/40 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-terracotta hover:bg-burnt-orange text-white text-sm font-bold transition-colors disabled:opacity-60"
          >
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create Account'}
          </button>
        </form>

        {mode === 'login' && (
          <div className="mt-4 pt-3 border-t border-sandstone flex flex-wrap gap-2 text-[11px] text-taupe">
            <span>Demo logins:</span>
            <button
              type="button"
              onClick={() => {
                setEmail('fan@krikbuzz.dev');
                setPassword('Fan@12345');
              }}
              className="underline hover:text-terracotta font-semibold"
            >
              Fan
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => {
                setEmail('admin@krikbuzz.dev');
                setPassword('Admin@12345');
              }}
              className="underline hover:text-terracotta font-semibold"
            >
              Admin
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
