# AI apps (MCP)

Vost has a built-in [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server. An AI app that speaks MCP, such as LM Studio or Claude Desktop, can look up symbols and price history and see your alerts, watchlists, server jobs and [Paper account](trading.md). If you set an [access token](#actions), it can also run backtests, create, edit and delete price alerts, edit your watchlists, and place paper orders. Without the token it can only read.

To chat with a local model inside Vost itself, without another app, use the [Assistant](assistant.md). It has the same tools.

**Anyone who can reach your Vost server can read through it.** The read tools have no sign-in or token, just as with the rest of Vost's API, and Vost listens on every network address unless you set `HOST`. Requests made by other websites in a browser are refused. The access token guards the MCP actions only: Vost's own web API still accepts the same changes from any client on the network that is not a browser. Run Vost only on a network you trust (see [deployment](../DEPLOYMENT.md)). The app you connect sends what it reads to whatever model it uses, so with a cloud model your alerts, watchlists and Paper account leave your machine.

## The tools

| Tool | What it gives |
|---|---|
| `list_providers` | The data providers, with their timeframes and popular symbols |
| `search_symbols` | Symbols of one provider that match a name or ticker (`provider`, `query`) |
| `get_history` | Candles of one symbol (`provider`, `symbol`, `timeframe`): the latest 300 by default, or `bars` (at most 20000), or a `from` / `to` range in unix seconds |
| `get_market_lists` | The crypto lists of the market search |
| `list_alerts` | Your price alerts |
| `list_watchlists` | Your watchlists (empty until one has been changed, in the app or by an [action](#actions), which is when they are first saved) |
| `get_status` | Whether each data provider works right now, and what Vost records |
| `list_jobs` | The [server jobs](../DEPLOYMENT.md#running-user-code-on-the-server) and their state |
| `get_job` | One job with its result: the metrics, with long trade lists and tables cut short and per-bar series left out |
| `list_strategies` | The built-in strategies the server can backtest, with their parameters |
| `get_paper_account` | The Paper account: cash, open orders, the newest 50 closed orders and fills, positions, and how much of the [daily agent limit](#paper-orders-and-the-daily-agent-limit) is left |

A tool that takes `provider` and `symbol` also takes a [prefixed symbol](data.md#symbol-prefixes), such as `XETR:SAP` or `BINANCE:BTCUSDT`, with `provider` left out. This goes for `get_history` and for the actions below. A `provider` that disagrees with the prefix is an error. Results name the provider and its own symbol. Only `search_symbols` needs a `provider`.

A long history is a lot of text for a model. Ask for as many bars as you need, especially with a small local model.

## Actions

These tools change something, so they are off until you set an access token.

| Tool | What it does |
|---|---|
| `run_backtest` | Backtests a built-in strategy (`strategyId`, `params`) or a Pine Script v6 strategy (`source`) on a symbol (`provider`, `symbol`, `timeframe`) on the server: the latest 2000 bars by default, or `bars` (at most 20000), or `from` / `to`. Capital, position size, fee, slippage, shorts, stop loss and take profit can be set; left out, they are those of a new backtest in the app. A run that takes longer than about 50 seconds goes on in the background, and `get_job` reads it |
| `create_alert` | Creates a price alert (`provider`, `symbol`, then `condition` and `level`, or `conditions`; optionally `interval`, `check`, `trigger`, `expiresAt`, `notify`, `status`, `note`; see [the alert fields](../DEPLOYMENT.md#health-checks--updates)). An open Vost page shows it at once |
| `edit_alert` | Changes an alert (`id`; the same fields as `create_alert` except `provider` and `symbol`) and arms it again; `status` `paused` pauses it |
| `delete_alert` | Deletes an alert (`id`) for good |
| `create_watchlist` | Creates an empty watchlist (`name`). The list you are looking at stays the active one |
| `add_to_watchlist` | Adds a symbol (`provider`, `symbol`, `label`) to a watchlist: the active list and its first section, or the `list` and `section` named (by id or name). The symbol is not checked with the provider; `search_symbols` finds the right spelling |
| `remove_from_watchlist` | Removes a symbol (`provider`, `symbol`) from the active list or the `list` named, with its note and tags |
| `place_paper_order` | Places a paper order (`provider`, `symbol`, `side`, `type`, `quantity`; `price` and `stopPrice` as the type needs; optionally `reduceOnly`, `takeProfit`, `stopLoss`, `referencePrice`, `confirmed`) |
| `modify_paper_order` | Changes the `price`, `stopPrice` or `quantity` of an open paper order (`id`) |
| `cancel_paper_order` | Cancels an open paper order (`id`) |
| `flatten_paper_position` | Closes the whole paper position of one market (`provider`, `symbol`, optionally `referencePrice`) with a market order |

An open Vost page shows a watchlist change at once. The last save wins: if you edit your watchlists in the page in the same moment, your edit replaces the app's change.

### Paper orders and the daily agent limit

Paper orders are paper money only: nothing is sent to any exchange. They follow the same rules as your own [orders](trading.md), and one a rule refuses is kept as rejected, with the reason. The Open orders and Order history tabs tag them **Agent**.

The **Daily agent limit** in [Trade settings](trading.md#trade-settings) is how much the orders of AI apps and the Assistant may add up to in one day (UTC), in USD. An order counts its quantity times the price it is expected to fill at, and a change counts the value it adds. Once an order would go above the limit, orders that open a position are refused. Orders that only close one (reduce-only, shrinking what is held, or closing the position) always go through, and still count. A resting order that is not reduce-only counts as closing only as far as the position also covers the other resting orders on its side. Cancelling an order or resetting the account gives nothing back. A limit of 0 lets an agent open nothing. Your own orders are never checked against it.

The server log has one `[mcp]` line for every action, run or refused.

### Set the token

1. Make a long random value, for example with `openssl rand -hex 24`. It must be at least 16 characters.
2. Start Vost with it as `VOST_MCP_TOKEN` (in `.env` with Docker Compose; see [deployment](../DEPLOYMENT.md#environment-variables)). The startup log then says `actions on`.
3. Give the same value to your AI app, as shown below. Keep it secret: whoever has it can change your alerts and watchlists, start backtests and trade the Paper account.

Some apps ask you before each tool call. Keep that on for the actions.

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

For the actions, add the token as a header next to `url`:

```json
{
  "mcpServers": {
    "vost": {
      "url": "http://localhost:8787/api/mcp",
      "headers": { "Authorization": "Bearer your-token-here" }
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

For the actions, add the token to the bridge's environment:

```json
"env": { "VOST_URL": "http://localhost:8787", "VOST_MCP_TOKEN": "your-token-here" }
```

The bridge reads `VOST_URL` (default `http://localhost:8787`), needs no `npm install`, and writes its messages for you to stderr, which Claude Desktop keeps in its logs. The same command works in any app that only starts a command.

### Any other MCP client

Point a client that supports Streamable HTTP at the endpoint above, or give a command-only client the bridge.

## If it does not connect

- The action tools are missing: check that the startup log says `actions on` and that your app sends the same token.
- Check that Vost answers: open `http://localhost:8787/api/health` in a browser.
- "Cannot reach Vost" from the bridge means `VOST_URL` is wrong or the server is not running.
- A `403` means the request came from a web page other than Vost. The server log has an `[mcp]` line with the reason.
