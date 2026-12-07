#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

if (!process.env.NEOMECHANICAL_API_KEY) {
  // stdout belongs to the protocol; the notice goes to stderr. The server still starts so a client can list the tools.
  process.stderr.write("NEOMECHANICAL_API_KEY is not set: tool calls will answer with an error until it is.\n");
}
try {
  await createServer().connect(new StdioServerTransport());
} catch (error) {
  process.stderr.write(`${error?.message || "The server could not start."}\n`);
  process.exit(1);
}
