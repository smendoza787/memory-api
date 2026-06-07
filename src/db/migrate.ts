import pool from "./pool";

async function migrate() {
  const client = await pool.connect();
  try {
    console.log("Running migrations...");

    await client.query("BEGIN");

    // Enable pgvector extension
    await client.query("CREATE EXTENSION IF NOT EXISTS vector");

    // Create memories table
    // all-MiniLM-L6-v2 produces 384-dimensional embeddings
    await client.query(`
      CREATE TABLE IF NOT EXISTS memories (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        content     TEXT        NOT NULL,
        embedding   vector(384),
        metadata    JSONB       NOT NULL DEFAULT '{}',
        created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    // IVFFlat index for fast approximate nearest-neighbor search
    // lists=100 is a good default for up to ~1M rows; tune upward as data grows
    await client.query(`
      CREATE INDEX IF NOT EXISTS memories_embedding_idx
      ON memories
      USING ivfflat (embedding vector_cosine_ops)
      WITH (lists = 100)
    `);

    // GIN index on metadata for fast JSONB queries
    await client.query(`
      CREATE INDEX IF NOT EXISTS memories_metadata_idx
      ON memories
      USING gin (metadata)
    `);

    // updated_at trigger
    await client.query(`
      CREATE OR REPLACE FUNCTION set_updated_at()
      RETURNS TRIGGER AS $$
      BEGIN
        NEW.updated_at = now();
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);

    await client.query(`
      DROP TRIGGER IF EXISTS memories_updated_at ON memories;
      CREATE TRIGGER memories_updated_at
        BEFORE UPDATE ON memories
        FOR EACH ROW EXECUTE FUNCTION set_updated_at()
    `);

    await client.query("COMMIT");
    console.log("✅ Migrations complete");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("❌ Migration failed:", err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
