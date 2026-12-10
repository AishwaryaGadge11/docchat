# CLAUDE.md — AI assistant rules & setup for DocChat

This file guides AI coding assistants (Claude Code / Cursor / etc.) working in
this repo. It also documents the prompts that drove the build and one place the
AI was wrong and how it was caught (per the take-home brief).

## Project in one paragraph

A from-scratch RAG app: users sign up, upload PDFs, and chat with them. Answers
are grounded in the user's own documents, cited, privacy-isolated per user,
version-aware (new upload supersedes old), and hard-deletable. TypeScript
throughout: Next.js + Tailwind (web), Express (api), Postgres + pgvector.

## Rules for working here

- **Never break tenancy.** Every query touching `documents`, `document_versions`,
  `chunks`, or `chat_messages` MUST filter by the authenticated `user_id`. There
  is no "admin" or unscoped read path. If you add an endpoint, scope it.
- **Grounding is the product.** Do not weaken the relevance gate or the strict
  answering prompt to make the bot "more helpful." A refusal is a correct
  outcome when the documents don't support an answer.
- **Keep secrets out of the repo.** All keys via env (`.env.example` documents
  them). Never commit `.env`.
- **TDD.** Write a failing test first, especially for retrieval, chunking,
  isolation, versioning, and deletion. Tests live next to the code (`*.test.ts`)
  and run on Vitest against a real pgvector Postgres.
- **Provider seam.** All model calls go through `apps/api/src/ai/`
  (`embeddings.ts`, `llm.ts`). Don't scatter `fetch` calls to Groq/Voyage across
  the codebase.
- **Embedding dimension is fixed** at 1024 (`EMBEDDING_DIM`), matching the
  `vector(1024)` column. Changing the embedding model means changing both.
- **Hard delete only.** No soft-delete flags.
- **Commit in small, test-backed increments.**

## Stack specifics

- Models: Groq `llama-3.3-70b-versatile` (answers), Groq `llama-4-scout`
  (page-image → Markdown), Voyage `voyage-3.5-lite` (embeddings).
- DB access: raw parameterized SQL via `pg`. Schema in `apps/api/schema.sql`,
  applied idempotently on boot.
- Postgres runs on host port **5433** locally (avoids a native 5432 Postgres).

## Main prompts used to build this

The build followed a brainstorm → spec → plan → execute workflow:

1. **Brainstorm:** "Build a 'chat with your documents' RAG app per this brief.
   Decide the stack and the behaviors that matter most. Prioritize: never give a
   wrong answer (cite sources, refuse when unsupported), strict privacy
   isolation, versioning (new upload supersedes old), table-heavy PDFs, and real
   deletion."
2. **Design decisions resolved with the user:** OpenAI → then Groq + Voyage for
   free tiers; deployed URL; strict grounded refusal over always-answering.
3. **Plan:** "Turn the spec into bite-sized, test-first tasks: scaffold, DB +
   schema, auth + isolation, AI seam, PDF render + chunker, ingestion pipeline,
   documents API, retrieval + grounded chat, frontend, Docker, deploy."
4. **Execute:** each task implemented test-first, committed on green.

## Where the AI was wrong, and how it was caught

### Case 1 (the best one): mocks passed, live testing caught it

**Bug:** The citation parser matched only ASCII `[1]` markers. All unit tests
passed — but they *mock* the LLM and feed it `[1]`. The first run against the
**real** Groq model (`gpt-oss-120b`) returned correct grounded answers with
**empty citations**, because the model cites with CJK brackets: `【1】`,
`【2†L1-L2】`.

**How it was caught:** A live end-to-end script (`apps/api/scripts/e2e.ts`) that
ingests a real PDF and asks real questions. The answers were right but
`citations: []` — obviously wrong for a grounded, cited answer.

**Fix:** Match multiple bracket styles (`/[[【](\d+)/`) and normalize markers to
`[n]` for display. Added a regression test pinning the `【n】` format.

**Lesson:** mocking the model is necessary for fast unit tests, but it can hide
real integration mismatches. Always verify the real provider end-to-end before
claiming it works.

### Case 2: a test-first invariant caught a subtle duplication

**Bug:** The first implementation of the chunker's overlap logic (AI-written)
duplicated whole tables. The overlap window simply took the last N characters of
the previous chunk — and since a Markdown table is short, that window re-included
the **entire table** in the next chunk. The "never split a table" guarantee
technically held, but the table was now **duplicated**, which would double-count
it in retrieval and could produce duplicate citations.

**How it was caught:** The test was written first and asserted the stronger
property — the table header appears in **exactly one** chunk:

```ts
const withTable = chunks.filter((c) => c.text.includes('| A | B |'));
expect(withTable).toHaveLength(1); // failed: got 2
```

It failed with `2`, exposing the duplication immediately — before the code was
ever run by hand.

**Fix:** Overlap exists only to preserve *prose* continuity for retrieval, so
table rows are now excluded from the overlap window
(`tailOverlap` in `apps/api/src/ingest/chunk.ts`). A table can therefore live in
exactly one chunk and never be duplicated.

**Lesson encoded as a rule:** assert the *strong* invariant ("exactly one"),
not the weak one ("not split"). The weak assertion would have passed on buggy
code.
