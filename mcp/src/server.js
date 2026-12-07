import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiError, SUPPORTED_ATTRIBUTES, createClient, isHttpUrl } from "./api.js";

const asResult = (value) => ({ content: [{ type: "text", text: JSON.stringify(value, null, 2) }] });
const asError = (error) => ({ isError: true, content: [{ type: "text", text: error instanceof ApiError ? error.message : `The check failed: ${error?.name || "Error"}.` }] });

export function createServer(options = {}) {
  const client = options.client ?? createClient({
      apiKey: options.apiKey ?? process.env.NEOMECHANICAL_API_KEY,
      baseUrl: options.baseUrl ?? (process.env.NEOMECHANICAL_API_BASE_URL || undefined),
      fetchImpl: options.fetchImpl,
      timeoutMs: options.timeoutMs,
      backoffMs: options.backoffMs
    });
  const server = new McpServer({ name: "neomechanical-moderation", version: "0.1.0" });
  const run = (work) => async (args, extra) => {
    try {
      return asResult(await work(args, { signal: extra?.signal }));
    } catch (error) {
      return asError(error);
    }
  };

  server.registerTool(
    "moderate_text",
    {
      title: "Moderate text",
      description: "Check a text with the Neomechanical moderation API. Returns the decision (clean, review or blocked), its severity, and a score from 0 to 1 for each category it found.",
      inputSchema: { text: z.string().min(1).describe("The text to check.") }
    },
    run(({ text }, request) => client.moderateText(text, request))
  );

  server.registerTool(
    "moderate_image",
    {
      title: "Moderate image",
      description: "Check an image by its public link. Returns the decision (clean, review or blocked), its severity and category scores. Add the caption or message text sent with the image if there is one.",
      inputSchema: {
        imageUrl: z.string().refine(isHttpUrl, "The image link must start with http:// or https://.").describe("A public http(s) link to the image."),
        text: z.string().optional().describe("Optional text that came with the image.")
      }
    },
    run(({ imageUrl, text }, request) => client.moderateImage(imageUrl, text, request))
  );

  server.registerTool(
    "analyze_comment",
    {
      title: "Analyze comment (Perspective-compatible route)",
      description: `Check a comment through the Perspective-compatible route, comments:analyze. Returns attributeScores for the attributes asked for. Supported attributes: ${SUPPORTED_ATTRIBUTES.join(", ")}.`,
      inputSchema: {
        text: z.string().min(1).describe("The comment text."),
        attributes: z.array(z.enum(SUPPORTED_ATTRIBUTES)).min(1).optional().describe("Attributes to score. Default: TOXICITY.")
      }
    },
    run(({ text, attributes }, request) => client.analyzeComment(text, attributes, request))
  );

  return server;
}
