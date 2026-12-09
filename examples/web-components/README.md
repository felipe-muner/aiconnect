# AI Connect example: a chat on a plain HTML page

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/tensorpass/aiconnect/tree/main/examples/web-components?file=index.html)

A bookshop page with no build step. One script tag from jsDelivr adds `<aiconnect-chat>`, and the chat reads the shop's catalog through the MCP server that `server.mjs` runs at `/api/mcp`. Each answer runs on the visitor's own AI account.

## Run it

On StackBlitz, the project installs and starts by itself. AI Wallet works on top level pages, so open the preview in its own tab with the arrow at the top right of the preview, then connect your AI from the chat. Inside the editor's preview, the chat offers a sign in to OpenRouter.

On your computer:

```bash
npm install
npm start
```

The page is at http://localhost:7107.

## Files

| File | What it does |
|---|---|
| `index.html` | The page, the script tag and the chat element with its system prompt, suggestions and tool labels |
| `server.mjs` | Serves the page and the MCP server at `/api/mcp`, over Streamable HTTP |
| `catalog.mjs` | The five books and the `search_books` tool |

The [Web Components guide](https://tensorpass.app/docs/modules/web-components) lists every attribute of the chat.
