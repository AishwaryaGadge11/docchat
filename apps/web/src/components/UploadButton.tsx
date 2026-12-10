'use client';

import { useRef, useState } from 'react';
import type { DocumentDTO } from '@pdf-ai/shared';
import { api, ApiError } from '@/lib/api';

export function UploadButton({
  documents,
  onUploaded,
}: {
  documents: DocumentDTO[];
  onUploaded: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleFile(file: File) {
    setError(null);
    if (file.type !== 'application/pdf') {
      setError('Only PDF files are supported.');
      return;
    }
    // Versioning UX: same name as an existing doc → confirm replacement.
    const exists = documents.some((d) => d.name === file.name);
    if (
      exists &&
      !window.confirm(
        `A document named "${file.name}" already exists. Upload as a new version? ` +
          'Answers will come from this new version, not the old one.',
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.uploadDocument(file);
      onUploaded();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) void handleFile(file);
        }}
        onClick={() => inputRef.current?.click()}
        className={`cursor-pointer rounded-xl border border-dashed px-4 py-7 text-center text-sm transition ${
          dragging
            ? 'border-[var(--pine)] bg-[var(--amber-wash)]/40'
            : 'border-[var(--line)] hover:border-[var(--pine)]'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        {busy ? (
          <span className="text-[var(--muted)]">Uploading…</span>
        ) : (
          <>
            <span className="font-medium text-[var(--pine)]">Add a PDF</span>
            <span className="mt-0.5 block text-xs text-[var(--muted)]">
              or drag one here
            </span>
          </>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-[#a23b2d]">{error}</p>}
    </div>
  );
}
