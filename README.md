# DocChat — Chat With Your Documents

Sign up, upload your own PDFs, and ask questions in plain language. Answers come
**only** from your documents, with **citations you can check**, and an honest
*"I couldn't find that"* when the documents don't contain the answer.

Built from scratch with retrieval-augmented generation (RAG). TypeScript
throughout: Next.js + Tailwind frontend, Express backend, Postgres + pgvector.

> **Live demo:** _<add your deployed URL here after deploying — see [Deploy](#deploy)>_

---

## Quick start (one command)

Prerequisites: **Docker** and one free API key —
[Groq](https://console.groq.com) (the LLM). Embeddings run **locally in-process**
(no key, no rate limits), so Groq is the only key you need.

```bash
# from the repo root
export GROQ_API_KEY=your_groq_key
docker compose up --build
```

Then open **http://localhost:3000**, sign up, and upload a PDF.

- Web: http://localhost:3000
- API: http://localhost:4000 (`/health` for a liveness check)
- Postgres: localhost:**5433** (mapped off 5432 to avoid clashing with a local Postgres)

Everything is free to run: Groq and Voyage both have free tiers, and the whole
stack runs locally in Docker at no cost.

---

## How it works

### The flow

```
Upload PDF ──► render each page to an image ──► vision model → Markdown (tables preserved)
          └──► chunk (table-aware) ──► embed (Voyage) ──► store vectors in pgvector

Ask a question ──► embed question ──► cosine search over YOUR current-version chunks
              └──► relevance gate ──► grounded LLM answer with [n] citations  ─or─  honest refusal
```

### How each user need from the brief is met

| What users said | How DocChat handles it |
|---|---|
| *"A wrong answer is worse than no answer. I need to see where each answer came from."* | A **relevance gate** refuses before calling the LLM when nothing retrieved is similar enough. The LLM is instructed to answer **only** from the provided sources and to emit `INSUFFICIENT_CONTEXT` otherwise. Every answer carries **citations** (document + page + snippet) built from the sources the model actually cited. |
| *"My documents are private."* | Strict multi-tenancy: a single `authRequired` middleware resolves the user from an httpOnly JWT cookie, and **every** database query is filtered by `user_id`. There is no code path that reads chunks without that filter. A test asserts user B gets a 404/empty for user A's data. |
| *"I upload a newer version — answers can't come from the old one."* | Uploading a file with an existing name creates a **new version** under the same document. Retrieval filters `version_id = current_version_id`, so **old versions never surface**. The new version only becomes current once fully ingested. |
| *"Long PDFs full of tables."* | Ingestion renders each page to an image and uses a **multimodal model to produce Markdown that preserves tables**, with plain-text extraction as an automatic per-page fallback. The chunker **never splits a table** across chunks. |
| *"I don't always know what's in my documents."* | Good semantic retrieval surfaces relevant passages; the refusal behavior means unknown content is reported, not fabricated. |
| *"When I delete something, I expect it to be gone."* | Deleting a document runs a single transaction that **hard-deletes** the document, all versions, all chunks + embeddings, and chat references. No soft-delete flags. A test verifies chunk count is 0 afterward. |

### Architecture

```
apps/web   Next.js (App Router) + Tailwind    → Vercel
apps/api   Express + TypeScript               → Render (Docker)
           Postgres + pgvector                → Render managed Postgres
packages/shared   Shared API-contract types (used by both ends)
```

- **Models:** Groq `openai/gpt-oss-120b` (answers) + Groq `llama-4-scout`
  (page-image → Markdown); embeddings from **`all-MiniLM-L6-v2` running locally**
  in-process (384-dim, no API, no rate limits). All behind a thin provider seam
  in `apps/api/src/ai/`. Groq account catalogs differ, so model names are
  overridable via `GROQ_CHAT_MODEL` / `GROQ_VISION_MODEL` (check yours at
  `GET /openai/v1/models`). Set `EMBEDDING_PROVIDER=voyage` (+ `VOYAGE_API_KEY`,
  `EMBEDDING_DIM=1024`) to use the Voyage API instead.
- **Graceful degradation:** if the configured vision model isn't available on
  your account, ingestion automatically falls back to plain-text extraction per
  page — the upload still succeeds, it just loses strict table structure.
- **Ingestion is asynchronous:** upload returns immediately with a `processing`
  status; a background task does the heavy lifting and flips the status to
  `ready` (or `error`). The UI polls and shows live status.

---

## Key decisions & trade-offs

- **Vision-to-Markdown for ingestion (not plain text extraction).** The brief
  stresses table-heavy PDFs, where plain extraction produces scrambled numbers.
  Rendering pages and letting a multimodal model transcribe them preserves table
  structure. **Trade-off:** more latency and token cost per page, and no OCR for
  scanned images beyond what the model reads. Mitigated by per-page text
  fallback so ingestion never hard-fails.
- **Relevance gate + strict prompt (two independent safety layers).** The gate
  refuses *before* the LLM when retrieval is weak; the prompt refuses *within*
  the LLM when context is insufficient. Defense in depth against the single
  worst outcome: a confident wrong answer.
- **No raw-PDF storage.** Render's free Postgres is 1GB. We persist extracted
  text + embeddings, which is all the citation UX needs (snippet + page).
  **Trade-off:** no "view the original PDF" — documented as a future item.
- **Raw SQL over an ORM.** pgvector + exact control over the tenancy filter is
  clearer and less magical in plain parameterized SQL.
- **Built-in email/password auth.** The brief wants to see auth built, not
  outsourced. bcrypt + JWT in an httpOnly cookie.
- **Monorepo with npm workspaces.** One `npm install`, shared types as the
  single source of truth for the API contract.

## What I chose **not** to build (and why)

| Not built | Why |
|---|---|
| Token streaming | Improves perceived speed, not correctness or trust. Fast-follow. |
| OCR for scanned/image-only PDFs | A materially larger problem; the vision model already reads digital PDFs well. |
| Original-PDF viewer / raw file storage | Free-tier storage limit; snippet + page citations meet the provenance need. |
| Sharing / teams / collaboration | The brief emphasizes privacy and isolation — the opposite direction. |
| Rate limiting / abuse protection | Needed for real production; out of scope for a graded take-home (noted as a risk). |
| Hybrid (BM25 + vector) search / re-ranking | Vector search + relevance gate is enough for v1; a quality fast-follow. |

## Biggest risks

1. **Hallucination despite grounding.** The gate and prompt reduce it, but no
   mitigation is perfect. Citations exist precisely so a user can verify before
   acting. This is the risk I'd watch hardest in production.
2. **Table-extraction fidelity.** Vision transcription is strong but can misread
   dense or merged-cell tables. Fallback is plain text.
3. **Groq free-tier rate limits.** Groq's free tier is finite; a heavy grading
   session could throttle answers. Handled with retry-with-backoff; a paid key
   removes the ceiling. (Embeddings run locally, so they have no such limit —
   this was a deliberate switch after Voyage's no-card free tier throttled at
   3 req/min on larger PDFs.)
4. **Local-embeddings memory.** The in-process embedding model adds ~150–250MB
   of runtime memory. Comfortable locally; **tight on Render's 512MB free tier**
   — bump the instance or set `EMBEDDING_PROVIDER=voyage` if it OOMs.
5. **Free-tier hosting.** Render free services cold-start (~30s first request)
   and free Postgres expires after 30 days. Fine for near-term grading.
6. **Scanned PDFs.** No dedicated OCR path; such files extract poorly.
7. **Dependency advisories.** A few dev/build-tool advisories remain (vitest →
   tinypool, next → postcss/esbuild) — not exposed in the deployed runtime. The
   file-upload path (multer) was upgraded to 2.x.

---

## AI setup

The assistant rules and the main prompts used to build this are in
[`CLAUDE.md`](./CLAUDE.md), along with documented cases where the AI was wrong
and how they were caught.

**The most instructive case (mocks passed, live testing caught it):** the
AI-written citation parser matched only ASCII `[1]` markers. In unit tests —
which *mock* the model and feed it `[1]` — everything passed. But the first run
against the **real** Groq model (`gpt-oss-120b`) produced correct, grounded
answers with **zero citations**, because that model cites with CJK brackets like
`【1】` and `【2†L1-L2】`. The lesson: mocking the model hid a real
integration mismatch; a live end-to-end run (`apps/api/scripts/e2e.ts`) exposed
it. Fix: match multiple bracket styles and normalize them to `[n]` for display,
with a regression test pinning the `【n】` format. See `apps/api/src/chat/answer.ts`.

A second case (caught by a test-first invariant): the chunk-overlap logic
**duplicated entire tables** into the next chunk. The test *"never splits a
table across chunks"* asserted the table header appears in exactly one chunk and
**failed with two**. Fix: exclude table rows from the prose-overlap window.

---

## Local development (without Docker)

```bash
npm install                 # installs all workspaces

# 1) Start Postgres with pgvector (any pgvector Postgres works)
docker run -d --name pdfai-pg -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=pdfai -p 5433:5432 pgvector/pgvector:pg16

# 2) Configure the API — copy .env.example and add your Groq key
cp .env.example apps/api/.env   # set GROQ_API_KEY (embeddings are local)

# 3) Run both apps
npm run dev:api      # http://localhost:4000
npm run dev:web      # http://localhost:3000
```

### Tests

```bash
npm test             # API test suite (needs the Postgres above running)
```

40 tests cover: schema + pgvector, auth + isolation, the AI seam (mocked),
the table-aware chunker, PDF rendering/extraction, the ingestion pipeline,
document versioning + hard delete, and the retrieval relevance gate + citations.

For a **live** end-to-end check against the real Groq + Voyage APIs (ingest a
PDF, ask grounded questions, confirm a refusal), with keys set in
`apps/api/.env`:

```bash
cd apps/api && npx tsx scripts/e2e.ts /path/to/any.pdf
```

---

## Deploy

**API + database → Render** (one blueprint):

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, point at the repo. `render.yaml` provisions
   the Dockerized API and a free Postgres with pgvector.
3. Set the `sync: false` env vars in the Render dashboard: `GROQ_API_KEY`,
   `VOYAGE_API_KEY`, and `WEB_ORIGIN` (your Vercel URL, below).
4. The schema (including `CREATE EXTENSION vector`) is applied automatically on
   first boot.

**Web → Vercel:**

1. **New Project** → import the repo → set **Root Directory = `apps/web`**.
2. Add env var `NEXT_PUBLIC_API_URL` = your Render API URL.
3. Deploy. Then set `WEB_ORIGIN` on Render to the resulting Vercel URL (for CORS)
   and redeploy the API.

---

## Project layout

```
apps/api/src/
  auth/        signup/login/me/logout, JWT cookie, authRequired gate
  ai/          provider seam: embeddings (Voyage) + llm/vision (Groq)
  ingest/      pdf render, table-aware chunker, async pipeline
  documents/   upload/list/status/delete + versioning
  chat/        user-scoped retrieval, relevance gate, grounded answers
apps/web/src/
  app/         login, signup, main shell (auth-gated)
  components/  AuthForm, UploadButton, DocumentList, Chat, Citation
  lib/api.ts   typed fetch client (sends the auth cookie)
packages/shared/src/types.ts   the API contract
```
