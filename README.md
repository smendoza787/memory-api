# memory-api

A minimal semantic memory store built with **Fastify**, **Postgres + pgvector**, and **Hugging Face** embeddings (`all-MiniLM-L6-v2`, 384 dimensions).

## Stack

| Layer      | Choice                              |
|------------|-------------------------------------|
| API        | Fastify + TypeScript                |
| Database   | Postgres 16 + pgvector              |
| Embeddings | HuggingFace `all-MiniLM-L6-v2` via `@huggingface/inference` SDK |
| Container  | Docker Compose                      |

---

## Setup

### 1. Get a free HuggingFace token

Sign up at [huggingface.co](https://huggingface.co) → Settings → Access Tokens → New token (read scope is enough).

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env and set HUGGINGFACE_TOKEN=hf_...
```

### 3. Start everything

```bash
docker compose up --build
```

This will:
1. Start Postgres with pgvector
2. Run the migration (creates `memories` table + indexes)
3. Start the API on **http://localhost:3000**

---

## API Reference

### `POST /memories` — Save a memory

```bash
curl -X POST http://localhost:3000/memories \
  -H "Content-Type: application/json" \
  -d '{
    "content": "Sergio prefers TypeScript for backend APIs and dislikes Java.",
    "metadata": { "source": "profile", "tags": ["engineering", "preferences"] }
  }'
```

**Response:**
```json
{
  "memory": {
    "id": "e3b0c442-...",
    "content": "Sergio prefers TypeScript for backend APIs and dislikes Java.",
    "metadata": { "source": "profile", "tags": ["engineering", "preferences"] },
    "created_at": "2026-06-07T00:00:00Z",
    "updated_at": "2026-06-07T00:00:00Z"
  }
}
```

---

### `GET /memories?q=<query>` — Semantic search

```bash
curl "http://localhost:3000/memories?q=what+languages+does+sergio+know&limit=5&min_score=0.4"
```

**Query params:**

| Param       | Default | Description                                      |
|-------------|---------|--------------------------------------------------|
| `q`         | —       | Required. Natural language search query.         |
| `limit`     | `10`    | Max results to return (1–100).                   |
| `min_score` | `0.3`   | Cosine similarity threshold (0–1).               |
| `metadata`  | —       | JSON-encoded JSONB containment filter (optional).|

**Filter by metadata:**
```bash
curl "http://localhost:3000/memories?q=engineering+preferences&metadata=%7B%22source%22%3A%22profile%22%7D"
# decoded: metadata={"source":"profile"}
```

**Response:**
```json
{
  "memories": [
    {
      "id": "e3b0c442-...",
      "content": "Sergio prefers TypeScript for backend APIs and dislikes Java.",
      "metadata": { "source": "profile" },
      "score": 0.87,
      "created_at": "...",
      "updated_at": "..."
    }
  ],
  "count": 1
}
```

---

### `GET /memories/:id` — Fetch by ID

```bash
curl http://localhost:3000/memories/e3b0c442-...
```

---

### `DELETE /memories/:id` — Delete a memory

```bash
curl -X DELETE http://localhost:3000/memories/e3b0c442-...
# 204 No Content on success
```

---

### `GET /health`

```bash
curl http://localhost:3000/health
# { "status": "ok" }
```

---

## Local development (without Docker)

```bash
npm install
cp .env.example .env  # fill in your values, point POSTGRES_HOST=localhost

# Run a local Postgres with pgvector:
docker run -d -p 5432:5432 \
  -e POSTGRES_DB=memories \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  pgvector/pgvector:pg16

# Migrate
npm run db:migrate

# Dev server with hot reload
npm run dev
```

---

## Schema

```sql
CREATE TABLE memories (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  content    TEXT        NOT NULL,
  embedding  vector(384),            -- all-MiniLM-L6-v2 output dims
  metadata   JSONB       NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- IVFFlat cosine index for fast ANN search
CREATE INDEX memories_embedding_idx ON memories
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- GIN index for JSONB metadata filtering
CREATE INDEX memories_metadata_idx ON memories USING gin (metadata);
```

---

## Notes

- **Embeddings** are generated via the `@huggingface/inference` SDK, which routes through `router.huggingface.co`. The old `api-inference.huggingface.co` pipeline endpoint is no longer used.
- **IVFFlat probes** — the search runs inside a transaction with `SET LOCAL ivfflat.probes = 100`, ensuring correct recall even on small datasets. As your dataset grows past ~10k rows you can tune this down for faster queries.
- **IVFFlat vs HNSW** — IVFFlat requires enough rows to populate its lists; HNSW is a better choice for smaller datasets and generally higher recall. Consider migrating the index if you keep the dataset small.
- Swap `all-MiniLM-L6-v2` for `BAAI/bge-large-en-v1.5` (1024 dims) if you need higher quality — update the `vector(384)` column and index accordingly.
