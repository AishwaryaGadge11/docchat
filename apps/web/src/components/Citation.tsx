'use client';

import { useState } from 'react';
import type { Citation as CitationType } from '@pdf-ai/shared';

export function CitationChips({ citations }: { citations: CitationType[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (citations.length === 0) return null;

  return (
    <div className="mt-3.5 border-t border-[var(--line)] pt-3">
      <p className="mb-1.5 text-xs text-[var(--muted)]">Based on</p>
      <div className="flex flex-wrap gap-1.5">
        {citations.map((c, i) => {
          const active = open === i;
          return (
            <button
              key={`${c.documentId}-${c.page}-${i}`}
              onClick={() => setOpen(active ? null : i)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition ${
                active
                  ? 'border-[var(--amber)] bg-[var(--amber-wash)] text-[var(--ink)]'
                  : 'border-[var(--line)] text-[var(--ink)] hover:border-[var(--amber)]'
              }`}
            >
              {/* highlighter mark */}
              <span className="h-2.5 w-2 rounded-[2px] bg-[var(--amber)]" aria-hidden="true" />
              <span className="max-w-[12rem] truncate font-medium">{c.documentName}</span>
              <span className="text-[var(--muted)]">page {c.page}</span>
            </button>
          );
        })}
      </div>

      {open !== null && (
        <figure className="mt-2.5 rounded-lg bg-[var(--amber-wash)]/60 py-2.5 pl-3 pr-3 [border-left:3px_solid_var(--amber)]">
          <blockquote className="text-sm leading-relaxed text-[var(--ink)]">
            {citations[open].snippet}
          </blockquote>
          <figcaption className="mt-1.5 text-xs text-[var(--muted)]">
            {citations[open].documentName}, page {citations[open].page}
          </figcaption>
        </figure>
      )}
    </div>
  );
}
