# AI apps (MCP)

Vost has a built-in [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server. An AI app that speaks MCP, such as LM Studio or Claude Desktop, can look up symbols and price history and see your alerts, watchlists and server jobs. The tools only read: they cannot change anything in Vost.

**Anyone who can reach your Vost server can use it.** There is no sign-in or token, just as with the rest of Vost's API, and Vost listens on every network address unless you set `HOST`. Requests made by other websites in a browser are refused. Run Vost only on a network you trust (see [deployment](../DEPLOYMENT.md)). The app you connect sends what it reads to whatever model it uses, so with a cloud model your alerts and watchlists leave your machine.

## The tools

| Tool | What it gives |
|---|---|
| `list_providers` | The data providers, with their timeframes and popular symbols |
| `search_symbols` | Symbols of one provider that match a name or ticker (`provider`, `query`) |
| `get_history` | Candles of one symbol (`provider`, `symbol`, `timeframe`): the latest 300 by default, or `bars` (at most 20000), or a `from` / `to` range in unix seconds |
| `get_market_lists` | The crypto lists of the market search |
| `list_alerts` | Your price alerts |
| `list_watchlists` | Your watchlists (empty until you have changed one in the app, which is when they are first saved) |
| `get_status` | Whether each data provider works right now, and what Vost records |
| `list_jobs` | The [server jobs](../DEPLOYMENT.md#running-user-code-on-the-server) and their state |
| `get_job` | One job with its result: the metrics, with long trade lists and tables cut short and per-bar series left out |

A long history is a lot of text for a model. Ask for as many bars as you need, especially with a small local model.

## Connecting

The endpoint is `http://localhost:8787/api/mcp`. Use your server's address in place of `localhost:8787` when Vost runs on another machine.

### LM Studio

In the right sidebar open **Program**, then **Install**, then **Edit mcp.json**, and add:

```json
{
  "mcpServers": {
    "vost": {
      "url": "http://localhost:8787/api/mcp"
    }
  }
}
```

### Claude Desktop

Claude Desktop starts a command for a local server, so it uses Vost's bridge. It needs Node 22.18 or newer on the same computer and a copy of the Vost folder; the Vost server itself may run elsewhere, such as in Docker. Open **Settings**, **Developer**, **Edit Config**, add this to `claude_desktop_config.json` with the full path to your copy, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "vost": {
      "command": "node",
      "args": ["/path/to/Vost/server/mcp/stdio.ts"],
      "env": { "VOST_URL": "http://localhost:8787" }
    }
  }
}
```

The bridge reads `VOST_URL` (default `http://localhost:8787`), needs no `npm install`, and writes its messages for you to stderr, which Claude Desktop keeps in its logs. The same command works in any app that only starts a command.

### Any other MCP client

Point a client that supports Streamable HTTP at the endpoint above, or give a command-only client the bridge.

## If it does not connect

- Check that Vost answers: open `http://localhost:8787/api/health` in a browser.
- "Cannot reach Vost" from the bridge means `VOST_URL` is wrong or the server is not running.
- A `403` means the request came from a web page other than Vost. The server log has an `[mcp]` line with the reason.
