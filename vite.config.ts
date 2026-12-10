import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { ChatRequestError, createAgriChatReply } from "./api/agri-chat.js";

function localAgriChatPlugin(apiKey: string, model?: string) {
  return {
    name: "local-agri-chat-api",
    configureServer(server: any) {
      server.middlewares.use("/api/agri-chat", async (request: any, response: any, next: () => void) => {
        if (request.method !== "POST") {
          response.statusCode = 405;
          response.setHeader("Allow", "POST");
          response.end(JSON.stringify({ error: "Method not allowed." }));
          return;
        }
        try {
          let rawBody = "";
          for await (const chunk of request) {
            rawBody += chunk.toString();
            if (rawBody.length > 16_000) {
              response.statusCode = 413;
              response.end(JSON.stringify({ error: "The chat request is too large." }));
              return;
            }
          }
          const body = JSON.parse(rawBody);
          const answer = await createAgriChatReply(body, apiKey, model);
          response.statusCode = 200;
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify({ answer }));
        } catch (error) {
          response.statusCode = error instanceof ChatRequestError ? error.status : 500;
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : "The AI service is temporarily unavailable." }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), localAgriChatPlugin(env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || "", env.GEMINI_MODEL || process.env.GEMINI_MODEL)],
    base: "./",
    optimizeDeps: {
      entries: ["index.html"],
    },
    build: {
      sourcemap: false,
      chunkSizeWarningLimit: 700,
      rollupOptions: {
        output: {
          manualChunks: {
            charts: ["recharts"],
            pdf: ["jspdf"],
            icons: ["lucide-react"],
          },
        },
      },
    },
  };
});
