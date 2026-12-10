'use client';

import { useState } from 'react';
import type { Citation as CitationType } from '@pdf-ai/shared';

export function CitationChips({ citations }: { citations: CitationType[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (citations.length === 0) return null;

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c, i) => (
          <button
            key={`${c.documentId}-${c.page}-${i}`}
            onClick={() => setOpen(open === i ? null : i)}
            className={`rounded-full border px-2.5 py-1 text-xs transition ${
              open === i
                ? 'border-[var(--accent)] bg-indigo-50 text-[var(--accent)]'
                : 'border-[var(--border)] text-[var(--muted)] hover:border-[var(--accent)]'
            }`}
            title={`${c.documentName}, page ${c.page}`}
          >
            {c.documentName} · p.{c.page}
          </button>
        ))}
      </div>
      {open !== null && (
        <blockquote className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--ink)]">
          <span className="mb-1 block text-xs font-medium text-[var(--muted)]">
            {citations[open].documentName} — page {citations[open].page}
          </span>
          “{citations[open].snippet}”
        </blockquote>
      )}
    </div>
  );
}
