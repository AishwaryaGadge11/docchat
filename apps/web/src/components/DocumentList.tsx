'use client';

import type { DocumentDTO } from '@pdf-ai/shared';
import { api } from '@/lib/api';

function StatusBadge({ doc }: { doc: DocumentDTO }) {
  if (doc.status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-amber-600">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
        Processing
      </span>
    );
  }
  if (doc.status === 'error') {
    return (
      <span className="text-xs text-red-600" title={doc.error ?? undefined}>
        Failed
      </span>
    );
  }
  return (
    <span className="text-xs text-[var(--muted)]">
      {doc.pageCount ?? '–'} pages{doc.versionNo > 1 ? ` · v${doc.versionNo}` : ''}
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
    if (!window.confirm(`Delete "${doc.name}"? This permanently removes it and all its data.`))
      return;
    await api.deleteDocument(doc.id);
    if (selectedId === doc.id) onSelect(null);
    onChanged();
  }

  return (
    <div className="mt-4">
      <button
        onClick={() => onSelect(null)}
        className={`mb-2 w-full rounded-lg px-3 py-2 text-left text-sm transition ${
          selectedId === null
            ? 'bg-[var(--accent)] text-white'
            : 'hover:bg-black/5'
        }`}
      >
        All documents
      </button>

      {documents.length === 0 ? (
        <p className="px-1 py-4 text-sm text-[var(--muted)]">
          No documents yet. Upload a PDF to start.
        </p>
      ) : (
        <ul className="space-y-1">
          {documents.map((doc) => (
            <li key={doc.id}>
              <button
                onClick={() => onSelect(doc.id)}
                className={`group flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2 text-left transition ${
                  selectedId === doc.id ? 'bg-black/5' : 'hover:bg-black/5'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {doc.name}
                  </span>
                  <StatusBadge doc={doc} />
                </span>
                <span
                  onClick={(e) => onDelete(e, doc)}
                  className="mt-0.5 shrink-0 text-xs text-[var(--muted)] opacity-0 transition hover:text-red-600 group-hover:opacity-100"
                  title="Delete document"
                  role="button"
                >
                  ✕
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
