import pool from "./db/pool";

export interface Memory {
  id: string;
  content: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface MemoryWithScore extends Memory {
  score: number; // cosine similarity, 0–1 (higher = more similar)
}

export interface SaveMemoryInput {
  content: string;
  embedding: number[];
  metadata?: Record<string, unknown>;
}

export interface SearchMemoriesInput {
  embedding: number[];
  limit?: number;
  minScore?: number;
  metadata?: Record<string, unknown>; // optional JSONB filter (exact containment)
}

/**
 * Persist a new memory with its embedding and optional metadata.
 */
export async function saveMemory(input: SaveMemoryInput): Promise<Memory> {
  const { content, embedding, metadata = {} } = input;

  // pgvector expects the embedding as a Postgres vector literal: '[0.1, 0.2, ...]'
  const vectorLiteral = `[${embedding.join(",")}]`;

  const { rows } = await pool.query<Memory>(
    `INSERT INTO memories (content, embedding, metadata)
     VALUES ($1, $2::vector, $3::jsonb)
     RETURNING id, content, metadata, created_at, updated_at`,
    [content, vectorLiteral, JSON.stringify(metadata)]
  );

  return rows[0];
}

/**
 * Semantic search: find memories closest to the query embedding.
 * Uses cosine distance (<=>). Score = 1 - distance (so 1.0 = identical).
 */
export async function searchMemories(
  input: SearchMemoriesInput
): Promise<MemoryWithScore[]> {
  const { embedding, limit = 10, minScore = 0.3, metadata } = input;

  const vectorLiteral = `[${embedding.join(",")}]`;

  // Build optional JSONB containment filter
  // e.g. metadata = { source: "slack" } → WHERE metadata @> '{"source":"slack"}'
  const metadataFilter =
    metadata && Object.keys(metadata).length > 0
      ? `AND metadata @> $3::jsonb`
      : "";

  const params: unknown[] = [vectorLiteral, limit];
  if (metadataFilter) params.push(JSON.stringify(metadata));

  const client = await pool.connect();
  let rows: MemoryWithScore[];
  try {
    await client.query("BEGIN");
    // SET LOCAL scopes the probe count to this transaction, safe for pooled connections
    await client.query("SET LOCAL ivfflat.probes = 100");
    ({ rows } = await client.query<MemoryWithScore>(
      `SELECT
         id,
         content,
         metadata,
         created_at,
         updated_at,
         1 - (embedding <=> $1::vector) AS score
       FROM memories
       WHERE 1 - (embedding <=> $1::vector) >= ${minScore}
       ${metadataFilter}
       ORDER BY embedding <=> $1::vector
       LIMIT $2`,
      params
    ));
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  return rows!
}

/**
 * Fetch a single memory by ID.
 */
export async function getMemoryById(id: string): Promise<Memory | null> {
  const { rows } = await pool.query<Memory>(
    `SELECT id, content, metadata, created_at, updated_at
     FROM memories
     WHERE id = $1`,
    [id]
  );
  return rows[0] ?? null;
}

/**
 * Delete a memory by ID. Returns true if a row was deleted.
 */
export async function deleteMemory(id: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `DELETE FROM memories WHERE id = $1`,
    [id]
  );
  return (rowCount ?? 0) > 0;
}
