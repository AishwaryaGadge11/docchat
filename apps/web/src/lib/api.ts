import type {
  ChatMessageDTO,
  ChatResponse,
  DocumentDTO,
  UploadResponse,
  User,
} from '@pdf-ai/shared';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  signup: (email: string, password: string) =>
    req<{ user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  login: (email: string, password: string) =>
    req<{ user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => req<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  me: () => req<{ user: User }>('/auth/me'),

  // Documents
  listDocuments: () => req<{ documents: DocumentDTO[] }>('/documents'),
  uploadDocument: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return req<UploadResponse>('/documents', { method: 'POST', body: form });
  },
  documentStatus: (id: string) => req<DocumentDTO>(`/documents/${id}/status`),
  deleteDocument: (id: string) =>
    req<{ ok: boolean }>(`/documents/${id}`, { method: 'DELETE' }),

  // Chat
  ask: (question: string, documentId?: string) =>
    req<ChatResponse>('/chat', {
      method: 'POST',
      body: JSON.stringify({ question, documentId }),
    }),
  history: (documentId?: string) =>
    req<{ messages: ChatMessageDTO[] }>(
      `/chat/history${documentId ? `?documentId=${documentId}` : ''}`,
    ),
};

export { ApiError };
