'use client';

import { useEffect, useRef, useState } from 'react';
import type { Citation, DocumentDTO } from '@pdf-ai/shared';
import { api, ApiError } from '@/lib/api';
import { CitationChips } from '@/components/Citation';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  refused?: boolean;
}

export function Chat({
  documents,
  selectedId,
}: {
  documents: DocumentDTO[];
  selectedId: string | null;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const selectedDoc = documents.find((d) => d.id === selectedId) ?? null;
  const readyCount = documents.filter((d) => d.status === 'ready').length;
  const scopeLabel = selectedDoc ? selectedDoc.name : 'all documents';

  // Load history whenever the scope changes.
  useEffect(() => {
    let cancelled = false;
    api
      .history(selectedId ?? undefined)
      .then((res) => {
        if (cancelled) return;
        setTurns(
          res.messages.map((m) => ({
            role: m.role,
            content: m.content,
            citations: m.citations,
            refused: m.role === 'assistant' && m.citations.length === 0 &&
              m.content.startsWith("I couldn't find"),
          })),
        );
      })
      .catch(() => setTurns([]));
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, loading]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const question = input.trim();
    if (!question || loading) return;
    setError(null);
    setInput('');
    setTurns((t) => [...t, { role: 'user', content: question, citations: [] }]);
    setLoading(true);
    try {
      const res = await api.ask(question, selectedId ?? undefined);
      setTurns((t) => [
        ...t,
        {
          role: 'assistant',
          content: res.answer,
          citations: res.citations,
          refused: res.refused,
        },
      ]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--border)] px-6 py-3">
        <h2 className="text-sm font-medium">
          Asking <span className="text-[var(--accent)]">{scopeLabel}</span>
        </h2>
        <p className="text-xs text-[var(--muted)]">
          {readyCount} document{readyCount === 1 ? '' : 's'} ready · answers are
          grounded and cited
        </p>
      </div>

      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 py-5">
        {turns.length === 0 && (
          <div className="mx-auto mt-10 max-w-md text-center text-sm text-[var(--muted)]">
            <p className="text-base font-medium text-[var(--ink)]">
              Ask a question about your documents
            </p>
            <p className="mt-2">
              Answers come only from what&apos;s in your uploads, with citations
              you can check. If the answer isn&apos;t there, you&apos;ll be told
              — not guessed at.
            </p>
          </div>
        )}

        {turns.map((turn, i) =>
          turn.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-[var(--accent)] px-4 py-2.5 text-sm text-white">
                {turn.content}
              </div>
            </div>
          ) : (
            <div key={i} className="flex justify-start">
              <div
                className={`max-w-[85%] rounded-2xl rounded-bl-sm border px-4 py-3 text-sm ${
                  turn.refused
                    ? 'border-dashed border-[var(--border)] bg-transparent text-[var(--muted)]'
                    : 'border-[var(--border)] bg-[var(--panel)]'
                }`}
              >
                <p className="whitespace-pre-wrap">{turn.content}</p>
                {!turn.refused && <CitationChips citations={turn.citations} />}
              </div>
            </div>
          ),
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-sm text-[var(--muted)]">
              <span className="inline-flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--muted)]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--muted)] [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--muted)] [animation-delay:300ms]" />
              </span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={onSubmit}
        className="border-t border-[var(--border)] px-6 py-4"
      >
        {error && <p className="mb-2 text-xs text-red-600">{error}</p>}
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void onSubmit(e);
              }
            }}
            rows={1}
            placeholder={
              readyCount === 0
                ? 'Upload and process a document first…'
                : `Ask about ${scopeLabel}…`
            }
            disabled={readyCount === 0}
            className="max-h-32 flex-1 resize-none rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)] disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading || !input.trim() || readyCount === 0}
            className="rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
          >
            Ask
          </button>
        </div>
      </form>
    </div>
  );
}
