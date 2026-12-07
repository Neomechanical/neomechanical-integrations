# Neomechanical moderation MCP server

An MCP server (stdio) that lets an MCP client check text and images with the Neomechanical moderation API.

## Tools

| Tool | What it does |
| --- | --- |
| `moderate_text` | Checks a text. Returns the decision (`clean`, `review`, `blocked`), severity, confidence and a score from 0 to 1 per category. |
| `moderate_image` | Checks an image by its public link, with optional text that came with it. Same answer. |
| `analyze_comment` | Checks a comment through the Perspective-compatible route (`comments:analyze`). Attributes: TOXICITY, IDENTITY_ATTACK, INSULT, THREAT, SEXUALLY_EXPLICIT. Returns `attributeScores`. |

Categories and decision rules: https://neomechanical.com/docs/categories. The route: https://neomechanical.com/migrate-from-perspective. Prices: https://neomechanical.com/pricing.

## Setup

Create an API key at https://neomechanical.com and put it in the environment variable `NEOMECHANICAL_API_KEY`. The key is never logged. Needs Node.js 20.3 or newer. Optional: `NEOMECHANICAL_API_BASE_URL` points the server at another API address (default `https://api.neomechanical.com`).

### Any MCP client

Most clients take a server as a command with its environment. Put your key in `env`, in a settings file that stays on your own computer.

```json
{
  "mcpServers": {
    "neomechanical-moderation": {
      "command": "npx",
      "args": ["-y", "neomechanical-mcp"],
      "env": { "NEOMECHANICAL_API_KEY": "YOUR_KEY" }
    }
  }
}
```

A client that reads environment variables in that file can take the key from your shell instead: `"env": { "NEOMECHANICAL_API_KEY": "${env:NEOMECHANICAL_API_KEY}" }`.

### VS Code (`.vscode/mcp.json`)

VS Code asks for the key once and keeps it out of the file, so the file is safe to commit.

```json
{
  "inputs": [
    { "type": "promptString", "id": "neomechanical-api-key", "description": "Neomechanical API key", "password": true }
  ],
  "servers": {
    "neomechanical-moderation": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "neomechanical-mcp"],
      "env": { "NEOMECHANICAL_API_KEY": "${input:neomechanical-api-key}" }
    }
  }
}
```

## Errors and billing

A missing, refused or expired key, an account out of credits and a rate limit each come back as a tool error with a plain message.

- `moderate_text` and `moderate_image` send an idempotency key. A rate limit, a server error, a network error or a check that is still running is retried with the same key, so the check is processed and billed once.
- `analyze_comment` sends no idempotency key. Only a rate limit is retried, because the API refuses it before it scans or bills anything. A server error or a timeout is returned as an error and is never repeated by this server.
- A call that has not finished after 28 seconds is cut off with an error, before an MCP client's own 60 second limit.
