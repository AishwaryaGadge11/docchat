'use client';

import type { DocumentDTO } from '@pdf-ai/shared';
import { api } from '@/lib/api';

function StatusLine({ doc }: { doc: DocumentDTO }) {
  if (doc.status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-[var(--amber)]">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--amber)]" />
        Reading it…
      </span>
    );
  }
  if (doc.status === 'error') {
    return (
      <span className="text-xs text-[#a23b2d]" title={doc.error ?? undefined}>
        Couldn&apos;t process
      </span>
    );
  }
  const pages =
    doc.pageCount === null ? 'Ready' : `${doc.pageCount} page${doc.pageCount === 1 ? '' : 's'}`;
  return (
    <span className="text-xs text-[var(--muted)]">
      {pages}
      {doc.versionNo > 1 ? ` · version ${doc.versionNo}` : ''}
    </span>
  );
}

export function DocumentList({
  documents,
  selectedId,
  onSelect,
  onChanged,
}: {
  documents: DocumentDTO[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChanged: () => void;
}) {
  async function onDelete(e: React.MouseEvent, doc: DocumentDTO) {
    e.stopPropagation();
    if (
      !window.confirm(
        `Delete "${doc.name}"? This permanently removes it and everything taken from it.`,
      )
    )
      return;
    await api.deleteDocument(doc.id);
    if (selectedId === doc.id) onSelect(null);
    onChanged();
  }

  return (
    <nav className="mt-5 flex-1">
      <p className="mb-2 px-1 text-xs font-medium text-[var(--muted)]">Your documents</p>

      <button
        onClick={() => onSelect(null)}
        className={`mb-1 w-full rounded-lg px-3 py-2 text-left text-sm transition ${
          selectedId === null
            ? 'bg-[var(--pine)] text-white'
            : 'text-[var(--ink)] hover:bg-black/[0.04]'
        }`}
      >
        Everything
      </button>

      {documents.length === 0 ? (
        <p className="px-1 py-3 text-sm leading-relaxed text-[var(--muted)]">
          Nothing here yet. Add a PDF above and ask it anything.
        </p>
      ) : (
        <ul className="space-y-0.5">
          {documents.map((doc) => {
            const active = selectedId === doc.id;
            return (
              <li key={doc.id}>
                <button
                  onClick={() => onSelect(doc.id)}
                  className={`group flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left transition ${
                    active ? 'bg-black/[0.05]' : 'hover:bg-black/[0.04]'
                  }`}
                >
                  <span
                    className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                      active ? 'bg-[var(--pine)]' : 'bg-[var(--line)]'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--ink)]">
                      {doc.name}
                    </span>
                    <StatusLine doc={doc} />
                  </span>
                  <span
                    onClick={(e) => onDelete(e, doc)}
                    className="-mr-1 shrink-0 rounded px-1 text-[var(--muted)] opacity-0 transition hover:text-[#a23b2d] group-hover:opacity-100"
                    title="Delete document"
                    role="button"
                    aria-label={`Delete ${doc.name}`}
                  >
                    ✕
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}
