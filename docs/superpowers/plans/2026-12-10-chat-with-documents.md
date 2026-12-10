# Chat With Your Documents — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed RAG app where a user signs up, uploads PDFs, and chats with them — answers are grounded, cited, privacy-isolated, version-aware, and hard-deletable.

**Architecture:** npm-workspace monorepo. Next.js+Tailwind frontend (Vercel) talks to an Express+TS API (Render) over a cookie-authed JSON API. Postgres+pgvector stores users, documents, versions, chunks+embeddings, chat. Ingestion renders PDF pages to images, extracts table-aware markdown via Groq vision, chunks, embeds via Voyage, stores vectors. Retrieval does user-scoped cosine search over current-version chunks with a relevance gate before a strict grounded-answer LLM call.

**Tech Stack:** TypeScript, Next.js (App Router), Tailwind, Express, `pg`, pgvector, `pdfjs-dist`+`@napi-rs/canvas`, Groq SDK (OpenAI-compatible), Voyage AI REST, `bcryptjs`, `jsonwebtoken`, `multer`, `zod`, `vitest`, Docker.

## Global Constraints

- TypeScript throughout; Node 20+.
- Every data query filtered by authenticated `user_id`. No unscoped reads.
- Embedding dimension constant `EMBEDDING_DIM = 1024` (voyage-3.5-lite). pgvector column must match.
- Secrets only via env; never committed. `.env.example` documents all keys.
- LLM provider behind `apps/api/src/ai/` seam; default `groq` (LLM) + `voyage` (embeddings).
- Grounded answering: refuse when retrieval is below relevance floor; never fabricate citations.
- Hard delete only — no soft-delete flags.

---

## File structure

```
pdf-ai/
├── package.json                      # npm workspaces root
├── docker-compose.yml                # postgres + api + web
├── render.yaml                       # Render blueprint
├── .env.example
├── CLAUDE.md
├── README.md
├── packages/shared/
│   ├── package.json
│   └── src/types.ts                  # API request/response contracts
└── apps/
    ├── api/
    │   ├── package.json
    │   ├── tsconfig.json
    │   ├── vitest.config.ts
    │   ├── Dockerfile
    │   ├── schema.sql                # idempotent DDL
    │   └── src/
    │       ├── index.ts              # express bootstrap, CORS, routes
    │       ├── db.ts                 # pg pool + schema init + query helper
    │       ├── config.ts             # env loading/validation
    │       ├── auth/
    │       │   ├── auth.service.ts   # hash, verify, jwt sign/verify
    │       │   ├── auth.middleware.ts# authRequired → req.userId
    │       │   └── auth.routes.ts
    │       ├── ai/
    │       │   ├── llm.ts            # chat + vision (groq)
    │       │   └── embeddings.ts     # embed (voyage)
    │       ├── ingest/
    │       │   ├── pdf.ts            # render pages → PNG buffers
    │       │   ├── chunk.ts          # markdown → chunks
    │       │   └── pipeline.ts       # orchestrate ingest, update status
    │       ├── documents/
    │       │   ├── documents.service.ts
    │       │   └── documents.routes.ts
    │       └── chat/
    │           ├── retrieve.ts       # user-scoped vector search + gate
    │           ├── answer.ts         # prompt + grounded call
    │           └── chat.routes.ts
    └── web/
        ├── package.json
        ├── next.config.js / tailwind / tsconfig
        └── src/
            ├── app/(auth)/login, signup/page.tsx
            ├── app/(app)/page.tsx    # main shell
            ├── lib/api.ts            # fetch wrapper (credentials: include)
            └── components/
                ├── DocumentList.tsx
                ├── UploadButton.tsx
                ├── Chat.tsx
                └── Citation.tsx
```

---

## Task 1: Monorepo scaffold + shared types

**Files:** Create root `package.json` (workspaces: `apps/*`, `packages/*`), `.gitignore`, `.env.example`, `packages/shared/{package.json,src/types.ts}`, `apps/api/package.json`, `apps/web/package.json` (stub).

**Interfaces — Produces:** shared `types.ts` with `User`, `DocumentDTO`, `VersionStatus = 'processing'|'ready'|'error'`, `Citation = {documentName,page,snippet}`, `ChatResponse = {answer,citations:Citation[],refused:boolean}`, auth request bodies.

- [ ] Init git repo (`git init`), root `package.json` with workspaces + scripts.
- [ ] Write `packages/shared/src/types.ts` with all DTOs above.
- [ ] `.gitignore` (node_modules, .env, dist, .next), `.env.example` listing: `DATABASE_URL, JWT_SECRET, GROQ_API_KEY, VOYAGE_API_KEY, WEB_ORIGIN, PORT, NEXT_PUBLIC_API_URL`.
- [ ] Commit: `chore: monorepo scaffold + shared types`.

**Testable deliverable:** `npm install` resolves workspaces; `tsc --noEmit` on shared passes.

---

## Task 2: API bootstrap, config, DB pool + schema

**Files:** `apps/api/src/{config.ts,db.ts,index.ts}`, `apps/api/schema.sql`, `apps/api/vitest.config.ts`, `tsconfig.json`.

**Interfaces — Produces:** `query(sql,params)` helper; `pool`; `initSchema()`; `config` object (validated env via zod). Express app on `PORT` with `/health`.

- [ ] `config.ts`: zod-parse env; throw on missing required in prod.
- [ ] `schema.sql`: `CREATE EXTENSION IF NOT EXISTS vector;` + tables (users, documents, document_versions, chunks with `embedding vector(1024)`, chat_messages) + indexes (ivfflat cosine on chunks.embedding, btree on user_id/document_id). All `IF NOT EXISTS`.
- [ ] `db.ts`: `pg.Pool` from `DATABASE_URL`; `initSchema()` runs `schema.sql`; `query()` wrapper.
- [ ] `index.ts`: express, json, cookie-parser, CORS (origin `WEB_ORIGIN`, credentials), `GET /health` → `{ok:true}`. Call `initSchema()` on boot.
- [ ] **Test** (`db.test.ts`): against docker-compose postgres, `initSchema()` is idempotent (run twice, no error); insert+select a user row.
- [ ] Commit: `feat: api bootstrap, config, pg pool + schema`.

**Testable deliverable:** `GET /health` returns 200; schema init idempotent.

---

## Task 3: Auth (signup/login/me/logout) with isolation primitive

**Files:** `apps/api/src/auth/{auth.service.ts,auth.middleware.ts,auth.routes.ts}`; test `auth.test.ts`.

**Interfaces — Produces:** `hashPassword/verifyPassword`, `signToken(userId)/verifyToken`, `authRequired` middleware setting `req.userId`. Routes: `POST /auth/signup|login`, `POST /auth/logout`, `GET /auth/me`.

- [ ] **Test first:** `verifyPassword(pw, hash(pw))===true`; `verifyToken(signToken(id)).userId===id`; `authRequired` with no cookie → 401.
- [ ] Implement service (bcryptjs, jsonwebtoken), middleware (read httpOnly cookie `token`), routes (set Secure/SameSite cookie; signup rejects dup email; login validates).
- [ ] **Integration test:** signup → cookie set; `/auth/me` with cookie → user; without → 401.
- [ ] Commit: `feat: email+password auth with jwt cookie`.

**Testable deliverable:** full auth loop works; protected route rejects anonymous.

---

## Task 4: AI provider seam — embeddings (Voyage) + LLM/vision (Groq)

**Files:** `apps/api/src/ai/{embeddings.ts,llm.ts}`; tests mock HTTP.

**Interfaces — Produces:**
- `embedTexts(texts: string[], inputType: 'document'|'query'): Promise<number[][]>` (Voyage `voyage-3.5-lite`, 1024-dim).
- `chat(messages, opts): Promise<string>` (Groq `llama-3.3-70b-versatile`, low temp).
- `visionToMarkdown(pngBuffer: Buffer): Promise<string>` (Groq `llama-4-scout`, image + prompt → markdown).

- [ ] **Test:** `embedTexts` returns N vectors of length 1024 (mock Voyage response); dimension asserted against `EMBEDDING_DIM`. `chat` returns string from mocked Groq. Retry-on-429 with backoff covered.
- [ ] Implement with `fetch`; Groq via OpenAI-compatible endpoint; Voyage REST. Bounded retry/backoff helper shared.
- [ ] Commit: `feat: voyage embeddings + groq llm/vision seam`.

**Testable deliverable:** each function callable with mocked providers; dims validated.

---

## Task 5: Ingestion — PDF render + chunker

**Files:** `apps/api/src/ingest/{pdf.ts,chunk.ts}`; tests with a small fixture PDF.

**Interfaces — Produces:**
- `renderPages(pdf: Buffer): Promise<Buffer[]>` (PNG per page via pdfjs-dist + @napi-rs/canvas) and `extractTextPerPage(pdf): Promise<string[]>` (fallback).
- `chunkMarkdown(pages: {page:number,markdown:string}[]): {page:number,chunkIndex:number,text:string}[]` — ~600-token chunks, ~80 overlap, never split inside a markdown table (`|...|` blocks kept whole).

- [ ] **Test:** `chunkMarkdown` keeps a table block intact in one chunk; respects approx size; overlap present; page numbers preserved.
- [ ] **Test:** `renderPages` on a 2-page fixture returns 2 non-empty buffers; `extractTextPerPage` returns 2 strings.
- [ ] Implement.
- [ ] Commit: `feat: pdf rendering + table-aware chunker`.

**Testable deliverable:** chunker and renderer verified on a fixture.

---

## Task 6: Ingestion pipeline (orchestration + status)

**Files:** `apps/api/src/ingest/pipeline.ts`; test `pipeline.test.ts`.

**Interfaces — Consumes:** Task 4 (`visionToMarkdown`,`embedTexts`), Task 5 (`renderPages`,`extractTextPerPage`,`chunkMarkdown`). **Produces:** `ingestVersion(versionId): Promise<void>` — renders, vision-extracts (fallback to text on per-page failure), chunks, embeds, inserts chunks in a transaction, sets status `ready`/`error`. Bounded concurrency on vision calls.

- [ ] **Test:** with mocked AI, a fixture version transitions `processing→ready`, chunks+embeddings rows written, `current_version_id` set. Vision failure on a page falls back to text, still succeeds.
- [ ] Implement; on fatal error set status `error` + message, write nothing partial as current.
- [ ] Commit: `feat: async ingestion pipeline with status + fallback`.

**Testable deliverable:** end-to-end ingest of a fixture (mocked AI) produces queryable chunks.

---

## Task 7: Documents API (upload, list, status, delete + versioning)

**Files:** `apps/api/src/documents/{documents.service.ts,documents.routes.ts}`; test `documents.test.ts`.

**Interfaces — Consumes:** `ingestVersion`, `authRequired`. **Produces:** `POST /documents` (multer, pdf-only, size cap; resolves same-name → new version; kicks off async ingest; returns `{documentId,versionId,status:'processing'}`), `GET /documents`, `GET /documents/:id/status`, `DELETE /documents/:id`.

- [ ] **Test (isolation):** user B cannot GET/DELETE user A's doc (404). 
- [ ] **Test (versioning):** uploading same filename creates version 2 under same document; `current_version_id` updates after ready.
- [ ] **Test (delete):** after delete, chunks for that document are gone (count 0).
- [ ] Implement; async ingest fired via `ingestVersion(versionId).catch(logAndMarkError)`.
- [ ] Commit: `feat: documents upload/list/status/delete + versioning`.

**Testable deliverable:** upload→process→ready→delete cycle; cross-user denied.

---

## Task 8: Retrieval + grounded answering + chat API

**Files:** `apps/api/src/chat/{retrieve.ts,answer.ts,chat.routes.ts}`; tests.

**Interfaces — Consumes:** `embedTexts`,`chat`,`authRequired`. **Produces:**
- `retrieve(userId, question, documentId?): Promise<{chunks, bestScore}>` — cosine search `WHERE user_id` AND current versions only, top-k=10.
- `answer(question, chunks): Promise<ChatResponse>` — relevance gate (below floor → `{refused:true, answer:<cant-find>, citations:[]}`); else strict grounded Groq call, citations from used chunks.
- `POST /chat {documentId?,question}` → `ChatResponse`; persists chat_messages. `GET /chat/history`.

- [ ] **Test (refusal):** retrieval below floor → `refused:true`, no citations, no LLM call.
- [ ] **Test (citations):** answerable question (mocked chunks) → citations carry correct doc+page.
- [ ] **Test (isolation):** retrieve for user A never returns user B chunks.
- [ ] **Test (versioning):** only current-version chunks retrieved.
- [ ] Implement; strict system prompt (answer only from context; say can't find otherwise).
- [ ] Commit: `feat: user-scoped retrieval, relevance gate, grounded chat`.

**Testable deliverable:** grounded answers + refusal + citations, all user-scoped.

---

## Task 9: Frontend — auth, upload, document list

**Files:** `apps/web/src/lib/api.ts`, `app/(auth)/login|signup/page.tsx`, `app/(app)/page.tsx`, `components/{DocumentList,UploadButton}.tsx`, Tailwind config.

**Interfaces — Consumes:** API endpoints. `api.ts` wraps fetch with `credentials:'include'` + base `NEXT_PUBLIC_API_URL`.

- [ ] Login/signup pages → POST, redirect to app on success; show errors.
- [ ] App shell: fetch `/auth/me` (redirect to login if 401); `DocumentList` polls `/documents` + per-doc status; `UploadButton` drag-drop → POST, shows processing spinner; same-name upload confirms "replace as new version".
- [ ] Delete with confirm dialog.
- [ ] Commit: `feat: web auth + document management UI`.

**Testable deliverable:** can sign up, log in, upload, see status flip to ready, delete.

---

## Task 10: Frontend — chat with citations

**Files:** `apps/web/src/components/{Chat,Citation}.tsx`, wire into app shell.

- [ ] Chat thread; scope selector (all docs / specific doc); input → `POST /chat`.
- [ ] Assistant message renders answer + citation chips (`doc · p.N`); click expands snippet. Refusals render distinctly (muted, no chips).
- [ ] Load `/chat/history`.
- [ ] Commit: `feat: chat UI with inline citations and refusal state`.

**Testable deliverable:** ask a question, see grounded answer + clickable citations; unsupported question shows refusal.

---

## Task 11: Dockerization + local one-command run

**Files:** `docker-compose.yml`, `apps/api/Dockerfile`, api/web dev scripts.

- [ ] `docker-compose.yml`: `postgres` (pgvector image `pgvector/pgvector:pg16`), `api` (build, env, depends_on db), `web`.
- [ ] Verify `docker compose up` → web reachable, can sign up end-to-end locally.
- [ ] Commit: `chore: docker-compose one-command local run`.

**Testable deliverable:** `docker compose up` runs the whole app locally.

---

## Task 12: Deploy config (Vercel + Render) + README + CLAUDE.md

**Files:** `render.yaml`, `apps/web` Vercel settings notes, `README.md`, `CLAUDE.md`.

- [ ] `render.yaml`: web service for api (build/start, env), managed Postgres (pgvector), health check `/health`.
- [ ] README: run (deployed URL + `docker compose up`), how it works, decisions/trade-offs, what's cut + why, biggest risks, AI-was-wrong example.
- [ ] `CLAUDE.md`: project rules + the main prompts used.
- [ ] Deploy: push to GitHub, connect Render (api+db), connect Vercel (web), set env + CORS origin, run smoke test on live URL.
- [ ] Commit: `docs: deploy config, README, CLAUDE.md`.

**Testable deliverable:** live URL serves the app; README lets a stranger run it.

---

## Self-review notes

- **Spec coverage:** citations (T8,T10), isolation (T3,T7,T8), versioning (T7,T8), table ingestion (T5,T6), hard delete (T7), refusal (T8). Auth (T3). Deploy (T11,T12). Risks/AI-wrong (T12). All covered.
- **Type consistency:** `ChatResponse`/`Citation`/`VersionStatus` defined in T1 shared types, consumed by T8/T10. `ingestVersion`, `retrieve`, `answer`, `embedTexts`, `visionToMarkdown` signatures consistent across tasks.
- Embedding dim 1024 fixed in T1/T2/T4.
