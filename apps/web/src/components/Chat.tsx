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
      <div className="border-b border-[var(--line)] px-6 py-3.5">
        <h2 className="text-sm text-[var(--muted)]">
          Asking <span className="font-medium text-[var(--ink)]">{scopeLabel}</span>
        </h2>
      </div>

      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 py-6">
        {turns.length === 0 && (
          <div className="mx-auto mt-16 max-w-sm text-center">
            <p className="font-display text-2xl leading-snug text-[var(--ink)]">
              What do your documents say?
            </p>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">
              Answers come only from your uploads, each marked with the source it
              came from. When the answer isn&apos;t in your files, you&apos;ll hear
              that — not a guess.
            </p>
          </div>
        )}

        {turns.map((turn, i) =>
          turn.role === 'user' ? (
            <div key={i} className="flex justify-end">
              <div className="max-w-[80%] rounded-2xl rounded-br-sm bg-[var(--pine)] px-4 py-2.5 text-sm text-white">
                {turn.content}
              </div>
            </div>
          ) : (
            <div key={i} className="flex justify-start">
              <div
                className={`max-w-[42rem] rounded-2xl rounded-bl-sm px-4 py-3 text-sm ${
                  turn.refused
                    ? 'border border-dashed border-[var(--line)] italic text-[var(--muted)]'
                    : 'border border-[var(--line)] bg-[var(--panel)] shadow-[0_1px_2px_rgba(25,32,28,0.04)]'
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">{turn.content}</p>
                {!turn.refused && <CitationChips citations={turn.citations} />}
              </div>
            </div>
          ),
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl rounded-bl-sm border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-sm text-[var(--muted)]">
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
        className="border-t border-[var(--line)] px-6 py-4"
      >
        {error && <p className="mb-2 text-xs text-[#a23b2d]">{error}</p>}
        <div className="flex items-end gap-2 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-1.5 transition focus-within:border-[var(--pine)]">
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
                ? 'Add a document to begin…'
                : `Ask about ${scopeLabel}…`
            }
            disabled={readyCount === 0}
            className="max-h-32 flex-1 resize-none bg-transparent px-3 py-1.5 text-sm outline-none placeholder:text-[var(--muted)] disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={loading || !input.trim() || readyCount === 0}
            className="btn-primary shrink-0"
          >
            Ask
          </button>
        </div>
      </form>
    </div>
  );
}
