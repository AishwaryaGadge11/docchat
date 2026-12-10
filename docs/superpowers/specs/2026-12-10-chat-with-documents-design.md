# Chat With Your Documents — Design Spec

**Date:** 2026-12-10
**Author:** Aishwarya (with Claude Code)
**Context:** ViralLens take-home. Build a from-scratch RAG app where anyone can sign up, upload their own documents, and chat with them. 48-hour deadline.

---

## 1. Goal & success criteria

Ship the first version I would actually ship. It must hold up when a stranger signs up, uploads documents I've never seen, and asks their own questions. The brief's user quotes define what "good" means — each maps to a concrete requirement:

| User need (from brief) | Requirement |
|---|---|
| "A wrong answer is worse than no answer… I need to see where each answer came from." | **Grounded answers with citations.** Refuse when the documents don't support an answer. Every answer shows doc + page + snippet. |
| "My documents are private. Nobody should ever see them." | **Strict per-user isolation.** Every query scoped by authenticated user_id. No cross-tenant path. |
| "I upload a newer version… answers can't come from the old one." | **Versioning.** New upload supersedes old; retrieval only hits the current version. |
| "Long PDFs full of tables, not neat text." | **Table-aware ingestion** (vision-to-markdown). |
| "I don't always know what's in [my documents]." | Good retrieval + honest refusal so unknown content is surfaced, not hallucinated. |
| "When I delete something, I expect it to be gone." | **Hard delete** of document + all versions + chunks + embeddings in one transaction. |

**Non-negotiable behaviors graders will test:** honest refusal, visible citations, privacy isolation, version supersession, deletion.

---

## 2. Stack & architecture

TypeScript throughout. Monorepo via **npm workspaces**.

```
pdf-ai/
├── apps/
│   ├── web/      Next.js (App Router) + Tailwind  → Vercel
│   └── api/      Express + TypeScript             → Render (web service)
├── packages/
│   └── shared/   Shared TS types (API contracts)
├── docker-compose.yml   Local dev: postgres + api + web
├── render.yaml          Render blueprint (api + managed postgres)
└── README.md
```

- **Database:** Postgres + `pgvector` extension (Render managed Postgres free tier). One database holds everything.
- **DB access:** raw SQL via `pg`, with a single `schema.sql` applied on boot (idempotent `CREATE TABLE IF NOT EXISTS` / `CREATE EXTENSION IF NOT EXISTS vector`). No ORM — transparent and pgvector-friendly.
- **Deployment target:** deployed public URL (Vercel frontend + Render backend/DB). `docker compose up` is the local-dev mirror and reproducible fallback.

### Model provider (free tier)

Two free providers: **Groq** (LLM + vision) and **Voyage AI** (embeddings). Two free API keys (console.groq.com, dashboard.voyageai.com). Chosen over Gemini because Groq's free tier has far higher throughput and lower latency than Gemini's ~15 RPM, which was the limiting factor for answering.

| Purpose | Provider / Model | Notes |
|---|---|---|
| Answer generation | Groq `llama-3.3-70b-versatile` | Grounded answering. Fast, generous free-tier RPM/TPM. |
| Table/PDF ingestion (vision) | Groq `meta-llama/llama-4-scout-17b-16e-instruct` | Multimodal: page image → markdown preserving tables. |
| Embeddings | Voyage `voyage-3.5-lite` (1024-dim) | Free tier (200M tokens). Anthropic's recommended embedder. |

A **thin provider seam** (`apps/api/src/ai/` with `llm.ts` + `embeddings.ts` behind interfaces) isolates both providers. Swapping to an OpenAI key later is a config + single-module change, not a rewrite. Providers selected via env (`LLM_PROVIDER` default `groq`, `EMBEDDING_PROVIDER` default `voyage`). Exact model names/embedding dims verified against provider docs at implementation time; embedding dimension is a single config constant (`EMBEDDING_DIM = 1024`) wired into the pgvector column.

---

## 3. Data model

All tables carry `user_id` for tenancy. Embeddings stored in a pgvector column.

```sql
users              (id, email UNIQUE, password_hash, created_at)

documents          (id, user_id, name, current_version_id,
                    created_at)                              -- logical document (by name, per user)

document_versions  (id, document_id, user_id, version_no,
                    status, page_count, error, created_at)   -- status: processing|ready|error

chunks             (id, version_id, document_id, user_id,
                    page, chunk_index, text,
                    embedding vector(1024))                  -- one row per chunk (voyage-3.5-lite)

chat_messages      (id, user_id, document_id NULLABLE,
                    role, content, citations JSONB,
                    created_at)                              -- role: user|assistant
```

**Indexes:**
- `chunks`: ivfflat (or hnsw) index on `embedding` with `vector_cosine_ops`; btree on `(user_id, document_id)`.
- Retrieval always filters `WHERE user_id = $me` first, then current-version chunks.

**Why no raw-PDF storage:** Render free Postgres caps at 1GB. We persist extracted per-page text (in chunks) which is all the citation UX needs (snippet + page). Storing raw bytes is a documented "not built" (would move to object storage in production).

---

## 4. Auth & tenancy (privacy)

- **Signup/login:** email + password. Password hashed with `bcrypt`. Built in-house (no managed auth service) — the brief wants to see it built.
- **Session:** JWT signed with `JWT_SECRET`, delivered as an **httpOnly, Secure, SameSite cookie**.
- **Enforcement:** an `authRequired` Express middleware resolves `req.userId` from the cookie. **Every data query is parameterized by `req.userId`.** There is no code path that reads documents/chunks without a user_id filter — this is the isolation guarantee. A test asserts cross-user access returns 404/empty.
- **CORS:** API allows only the configured web origin; credentials enabled for the cookie.

---

## 5. Ingestion pipeline (table-aware)

Upload is **async**. The request returns immediately with a `document_version` in `processing`; a background task (in-process queue in the Express process) does the work and flips status to `ready` or `error`. The frontend polls `GET /documents/:id/status`.

**Steps:**
1. **Receive** PDF (multipart, `multer`, size cap e.g. 25MB, `application/pdf` only).
2. **Version resolution:** if a document with the same `name` exists for this user → create a new `document_version` (version_no + 1) under the same `documents` row and, on success, set it current. Else create a new `documents` row + version 1.
3. **Render pages → images:** `pdfjs-dist` (+ `@napi-rs/canvas`) renders each page to a PNG at ~150 DPI.
4. **Vision extraction:** each page image → Groq `llama-4-scout` with a prompt to return faithful **markdown preserving tables** (no invented content). **Fallback:** if vision fails for a page, fall back to `pdfjs-dist` raw text extraction for that page so ingestion never hard-fails. Pages processed with bounded concurrency to respect rate limits.
5. **Chunk:** per-page markdown split into ~600-token chunks with ~80-token overlap. Never split inside a markdown table. Each chunk records `page` and `chunk_index`.
6. **Embed:** batch chunks through Voyage `voyage-3.5-lite`.
7. **Store:** insert chunks + embeddings in a transaction; set version `status = ready`, `current_version_id` updated.

On any unrecoverable error: version `status = error`, `error` message stored, nothing half-written becomes current.

---

## 6. Retrieval & grounded answering

**Endpoint:** `POST /chat` `{ documentId?, question }`.

1. **Embed** the question (Voyage `voyage-3.5-lite`, with `input_type: "query"`).
2. **Retrieve:** pgvector cosine search, top-k (k≈10):
   ```sql
   WHERE user_id = $me
     AND version_id IN (current versions)
     [AND document_id = $documentId]   -- if scoped to one doc
   ORDER BY embedding <=> $queryVec
   LIMIT 10
   ```
   Only **current** versions participate — old versions can never surface.
3. **Relevance gate:** compute best similarity. If below a threshold (tuned, e.g. cosine distance floor), **short-circuit to refusal**: *"I couldn't find anything about that in your documents."* No LLM guess.
4. **Answer:** pass retrieved chunks (labeled with `[doc name, page N]`) to Groq `llama-3.3-70b-versatile` with a system prompt that: answers **only** from provided context; cites sources inline; and explicitly says it cannot find the answer if context is insufficient. Temperature low.
5. **Return** `{ answer, citations: [{ documentName, page, snippet }], refused: boolean }`. Citations derived from the chunks actually used/returned.

**Prompt discipline** is the core safety mechanism against the "wrong answer worse than no answer" failure. The relevance gate is the pre-LLM backstop.

---

## 7. Versioning & deletion

- **Versioning UX:** on upload, if the filename matches an existing document, the UI confirms *"A document named X already exists — upload as a new version (replaces the old one in answers)?"* On confirm, new version ingests; once `ready`, it becomes `current_version_id`. Old-version chunks remain in the table for audit but are **excluded from all retrieval** (retrieval filters to current versions). Simpler mental model: answers always reflect the latest.
- **Deletion:** `DELETE /documents/:id` runs one transaction removing the `documents` row, all its `document_versions`, all `chunks` (and embeddings), and related `chat_messages` references. Hard delete — no soft-delete flag. Confirmed in UI with a destructive-action dialog.

---

## 8. Frontend (Next.js + Tailwind)

Pages/views:
- **/signup, /login** — email+password forms.
- **/ (app)** — authenticated shell:
  - **Document list** (left): name, version badge, status (processing/ready/error), delete button. Upload button with drag-drop.
  - **Chat** (center): message thread; optional "ask against: [all docs | specific doc]" selector; input box.
  - **Answer rendering:** assistant message shows the answer with **citation chips** (doc · p.N); clicking a chip expands the source snippet. Refusals render distinctly (no fake citations).
- **Processing feedback:** uploaded doc shows a spinner and polls until ready/error.

Design: clean, legible, trustworthy (this is a "I make real decisions on this" product). Tailwind. Not templated — intentional typography/spacing.

---

## 9. API surface

```
POST   /auth/signup      {email, password} → set cookie
POST   /auth/login       {email, password} → set cookie
POST   /auth/logout
GET    /auth/me          → {user} | 401

GET    /documents                 → list (current user)
POST   /documents                 → upload (multipart) → {documentId, versionId, status}
GET    /documents/:id/status      → {status, versionNo, pageCount, error?}
DELETE /documents/:id             → hard delete

POST   /chat             {documentId?, question} → {answer, citations[], refused}
GET    /chat/history     {documentId?}           → messages
```

All except `/auth/signup|login` require the auth cookie and scope by user_id.

---

## 10. Testing strategy

- **Unit:** chunker (never splits tables, overlap correct), relevance gate (refuses below threshold), auth middleware (rejects missing/invalid cookie).
- **Integration (the behaviors graders test):**
  1. **Isolation:** user A cannot retrieve/delete user B's document (404/empty).
  2. **Refusal:** a question with no supporting content returns `refused: true`, no citations.
  3. **Citations:** an answerable question returns citations pointing at the correct page.
  4. **Versioning:** upload v2 of a doc; a fact changed between versions is answered from v2, never v1.
  5. **Deletion:** after delete, the doc's chunks are gone and it no longer appears in answers.
- **Manual:** a messy table-heavy PDF ingests and a table-specific question is answered correctly with the right page.

Test DB via the same Postgres (docker-compose) with a disposable schema.

---

## 11. Scope — what's NOT in v1 (and why)

| Not built | Why |
|---|---|
| Token streaming | Nice UX, not core to correctness/trust. Fast-follow. |
| OCR for scanned/image-only PDFs | Vision extraction handles digital PDFs well; OCR of pure scans is a larger problem. Documented risk. |
| Original-PDF viewer / raw file storage | Render free Postgres is 1GB; snippet+page citations meet the provenance need. Would use object storage in prod. |
| Sharing / collaboration / teams | Single-user privacy is the brief's emphasis; sharing is the opposite direction. |
| Rate limiting / abuse protection | Needed for real production; out of scope for a graded take-home (noted as risk). |
| Re-ranking / hybrid (BM25+vector) search | Vector + relevance gate is sufficient for v1; re-ranking is a quality fast-follow. |

---

## 12. Biggest risks (for README)

1. **Hallucination despite grounding** — mitigated by relevance gate + strict prompt, but no mitigation is perfect; a confidently-worded wrong answer is the scariest failure. Citations let users verify.
2. **Table extraction fidelity** — vision-to-markdown is strong but can misread dense/merged-cell tables. Fallback is raw text.
3. **Groq / Voyage free-tier rate limits** — Groq free tier has generous but finite RPM/TPM; Voyage free tier is 200M tokens. A heavy grading session or very large PDF could throttle; bounded concurrency, retries with backoff, and clear error states mitigate. Swapping to paid keys removes the ceiling.
4. **Render free-tier cold start (~30s) & 30-day Postgres expiry** — fine for near-term grading, documented.
5. **Scanned PDFs** — no OCR path; such files will extract poorly. Documented.

---

## 13. Deliverables (per brief)

- Repo with commit history.
- Run it: **deployed URL** + `docker compose up` one-command local.
- **README:** how to run, how it works, decisions/trade-offs, what was cut + why, biggest risks.
- **AI setup:** `CLAUDE.md` + key prompts, plus one documented case where the AI was wrong and how it was caught.
- **Demo video:** short demo + the one decision defended hardest (recommend: *strict grounded refusal over always-answering*).
