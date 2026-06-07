import { FastifyInstance } from "fastify";
import { z } from "zod";
import { embedOne } from "./embeddings";
import {
  saveMemory,
  searchMemories,
  getMemoryById,
  deleteMemory,
} from "./memories.repository";

// ── Zod schemas ────────────────────────────────────────────────────────────────

const SaveMemoryBody = z.object({
  content: z.string().min(1).max(10_000),
  metadata: z.record(z.unknown()).optional().default({}),
});

const SearchMemoriesQuery = z.object({
  q: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(10),
  min_score: z.coerce.number().min(0).max(1).optional().default(0.3),
  // Optional JSON-encoded metadata filter, e.g. ?metadata={"source":"slack"}
  metadata: z
    .string()
    .optional()
    .transform((v) => {
      if (!v) return undefined;
      try {
        return JSON.parse(v) as Record<string, unknown>;
      } catch {
        return undefined;
      }
    }),
});

const MemoryIdParam = z.object({
  id: z.string().uuid(),
});

// ── Plugin ─────────────────────────────────────────────────────────────────────

export async function memoriesRoutes(app: FastifyInstance) {
  /**
   * POST /memories
   * Save a new memory. Embeds the content automatically.
   */
  app.post("/memories", async (request, reply) => {
    const result = SaveMemoryBody.safeParse(request.body);
    if (!result.success) {
      return reply.status(400).send({ error: result.error.flatten() });
    }

    const { content, metadata } = result.data;

    const embedding = await embedOne(content);
    const memory = await saveMemory({ content, embedding, metadata });

    return reply.status(201).send({ memory });
  });

  /**
   * GET /memories?q=<query>&limit=10&min_score=0.3&metadata={"source":"slack"}
   * Semantic search over memories using cosine similarity.
   */
  app.get("/memories", async (request, reply) => {
    const result = SearchMemoriesQuery.safeParse(request.query);
    if (!result.success) {
      return reply.status(400).send({ error: result.error.flatten() });
    }

    const { q, limit, min_score, metadata } = result.data;

    const embedding = await embedOne(q);
    const memories = await searchMemories({
      embedding,
      limit,
      minScore: min_score,
      metadata,
    });

    return reply.send({ memories, count: memories.length });
  });

  /**
   * GET /memories/:id
   * Fetch a specific memory by ID.
   */
  app.get("/memories/:id", async (request, reply) => {
    const result = MemoryIdParam.safeParse(request.params);
    if (!result.success) {
      return reply.status(400).send({ error: "Invalid UUID" });
    }

    const memory = await getMemoryById(result.data.id);
    if (!memory) {
      return reply.status(404).send({ error: "Memory not found" });
    }

    return reply.send({ memory });
  });

  /**
   * DELETE /memories/:id
   * Remove a memory.
   */
  app.delete("/memories/:id", async (request, reply) => {
    const result = MemoryIdParam.safeParse(request.params);
    if (!result.success) {
      return reply.status(400).send({ error: "Invalid UUID" });
    }

    const deleted = await deleteMemory(result.data.id);
    if (!deleted) {
      return reply.status(404).send({ error: "Memory not found" });
    }

    return reply.status(204).send();
  });
}
