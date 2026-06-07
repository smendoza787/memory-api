import Fastify from "fastify";
import cors from "@fastify/cors";
import { memoriesRoutes } from "./routes";

const app = Fastify({
  logger: {
    transport:
      process.env.NODE_ENV !== "production"
        ? { target: "pino-pretty", options: { colorize: true } }
        : undefined,
  },
});

async function start() {
  await app.register(cors, { origin: true });
  await app.register(memoriesRoutes);

  // Health check
  app.get("/health", async () => ({ status: "ok" }));

  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? "0.0.0.0";

  await app.listen({ port, host });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
