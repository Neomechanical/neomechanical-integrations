# Neomechanical integrations

Three ways to use the [Neomechanical moderation API](https://neomechanical.com/docs) from tools you may already run. Each folder has its own README, tests and licence. You need a Neomechanical API key; prices are on https://neomechanical.com/pricing.

- **[WordPress plugin](wordpress/)** checks new comments and holds or marks as spam the ones you choose. It only makes WordPress stricter, and a comment is never approved by it. Install it from the zip; see the folder's README.
- **[Apify Actor](apify-actor/)** checks texts and image links in bulk, or the rows of an Apify dataset, and writes one result row per item with the decision, the category scores and the reasons.
- **[MCP server](mcp/)** (`neomechanical-mcp`) lets any MCP client check text, images and comments.

API reference: https://neomechanical.com/docs
