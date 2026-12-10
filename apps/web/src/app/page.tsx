'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { DocumentDTO, User } from '@pdf-ai/shared';
import { api } from '@/lib/api';
import { DocumentList } from '@/components/DocumentList';
import { UploadButton } from '@/components/UploadButton';
import { Chat } from '@/components/Chat';

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);
  const [documents, setDocuments] = useState<DocumentDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshDocs = useCallback(async () => {
    try {
      const res = await api.listDocuments();
      setDocuments(res.documents);
    } catch {
      /* ignore transient errors */
    }
  }, []);

  // Auth gate.
  useEffect(() => {
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setChecked(true);
        void refreshDocs();
      })
      .catch(() => router.replace('/login'));
  }, [router, refreshDocs]);

  // Poll while anything is still processing.
  useEffect(() => {
    const anyProcessing = documents.some((d) => d.status === 'processing');
    if (anyProcessing && !pollRef.current) {
      pollRef.current = setInterval(refreshDocs, 2000);
    } else if (!anyProcessing && pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [documents, refreshDocs]);

  async function logout() {
    await api.logout();
    router.replace('/login');
  }

  if (!checked) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-[var(--muted)]">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--panel)] px-6 py-3">
        <h1 className="text-lg font-semibold tracking-tight">DocChat</h1>
        <div className="flex items-center gap-4 text-sm">
          <span className="text-[var(--muted)]">{user?.email}</span>
          <button
            onClick={logout}
            className="rounded-lg border border-[var(--border)] px-3 py-1.5 transition hover:bg-black/5"
          >
            Log out
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="scroll-thin w-80 shrink-0 overflow-y-auto border-r border-[var(--border)] bg-[var(--panel)] p-4">
          <UploadButton documents={documents} onUploaded={refreshDocs} />
          <DocumentList
            documents={documents}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onChanged={refreshDocs}
          />
        </aside>

        <main className="min-w-0 flex-1">
          <Chat documents={documents} selectedId={selectedId} />
        </main>
      </div>
    </div>
  );
}
