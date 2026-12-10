'use client';

import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isSignup = mode === 'signup';

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isSignup) await api.signup(email, password);
      else await api.login(email, password);
      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-5 py-12">
      <div className="w-full max-w-[25rem]">
        <header className="mb-9">
          <div className="mb-3 flex items-center gap-2">
            <Mark />
            <span className="font-display text-xl text-[var(--ink)]">DocChat</span>
          </div>
          <h1 className="font-display text-[2rem] leading-[1.15] text-[var(--ink)]">
            Answers from your own documents, with the receipts.
          </h1>
          <p className="mt-3 text-[0.95rem] leading-relaxed text-[var(--muted)]">
            Ask questions in plain language. Every answer shows the source it came
            from — and says so plainly when the answer isn&apos;t in your files.
          </p>
        </header>

        <form onSubmit={onSubmit}>
          <div className="space-y-4">
            <Field label="Email">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="input"
                placeholder="you@example.com"
                autoComplete="email"
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input"
                placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
              />
            </Field>
          </div>

          {error && (
            <p className="mt-4 text-sm text-[#a23b2d]" role="alert">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading} className="btn-primary mt-6 w-full">
            {loading ? 'One moment…' : isSignup ? 'Create account' : 'Log in'}
          </button>
        </form>

        <p className="mt-6 text-sm text-[var(--muted)]">
          {isSignup ? 'Already have an account? ' : 'New here? '}
          <Link
            href={isSignup ? '/login' : '/signup'}
            className="font-medium text-[var(--pine)] underline-offset-4 hover:underline"
          >
            {isSignup ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </div>

      <style jsx>{`
        .input {
          width: 100%;
          border-radius: 0.6rem;
          border: 1px solid var(--line);
          background: var(--panel);
          padding: 0.6rem 0.8rem;
          font-size: 0.925rem;
          outline: none;
          transition: border-color 0.15s;
        }
        .input:focus {
          border-color: var(--pine);
        }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--ink)]">{label}</span>
      {children}
    </label>
  );
}

/** A small document-with-a-highlighted-line mark: the product in one glyph. */
export function Mark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="4" y="2.5" width="16" height="19" rx="2.5" fill="var(--pine)" />
      <rect x="7.5" y="7" width="9" height="1.6" rx="0.8" fill="#ffffff" opacity="0.65" />
      <rect x="7.5" y="10.5" width="9" height="1.6" rx="0.8" fill="#ffffff" opacity="0.65" />
      <rect x="7.5" y="14" width="6.5" height="2.2" rx="1.1" fill="var(--amber)" />
    </svg>
  );
}
