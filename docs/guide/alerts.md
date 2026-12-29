# Alerts

A price alert fires when the price crosses a level, by default once. The Vost server stores alerts and watches prices around the clock, so an alert fires even with every browser tab closed.

![The Alerts dialog with a triggered alert](../evidence/alerts-109/alerts-triggered-desktop.png)

## Adding an alert

Three ways in:

- Right-click the chart and choose **Add alert at** the price you clicked. The Alerts dialog opens with the provider, symbol and level filled in.
- Press the bell (**Alerts**) in the top bar and fill the form: **Provider**, **Symbol**, **Condition** (Crossing up, Crossing down or Crossing), **Level** and an optional **Note** (2000 characters), then **Add alert**.

![The chart right-click menu](../evidence/alerts-109/alerts-menu-desktop.png)

Alerts need a provider that the server fetches (an exchange or Yahoo); the Demo provider and CSV data cannot have alerts, and the dialog says so. The exchanges are watched on their live stream; Yahoo, which has none, is polled every `VOST_ALERT_POLL` seconds (60 by default).

## Managing alerts

The list shows newest first, with the symbol, provider, condition, level, an **Active** or **Triggered** badge and the note. Edit an alert's condition, level or note and save it, or delete it. The dialog has a **Sound** switch for the chime.

## Conditions, triggers, expiry and pause

An alert can hold up to five conditions that must all hold on the same candle: crossing, above or below a level; entering, leaving, inside or outside a price channel; or moving up or down by a percentage over a number of bars. It can be checked on every price update or only on closed candles, and fire once, once per bar, once per bar close or every time its conditions start to hold. It can also expire at a set time and be paused and resumed. Until the new create view ships, these are set through the [API](../DEPLOYMENT.md#health-checks--updates) or [MCP](mcp.md); the Alerts dialog adds and edits a single-level alert as before.

The list shows a **Paused** or **Expired** badge for such alerts, and an alert that fires more than once and stays active shows its latest firing. An alert whose first condition is not a single price level has no **Edit** button.

## When one fires

A popup shows **Alert fired** with the alert and a **Dismiss** button.

![The alert popup](../evidence/alerts-109/alerts-popup-desktop.png)

## Telegram

Set `VOST_TELEGRAM_BOT_TOKEN` and `VOST_TELEGRAM_CHAT_ID` on the server and every alert that fires also sends one Telegram message. The Alerts dialog says **Telegram is on** and has a **Send test message** button to check the setup; with the variables unset it says Telegram is off and names them. See [deployment](../DEPLOYMENT.md) for the variables.

## Placeholders and webhooks

Words in double braces in the **Note** are filled in when the alert fires, in the popup, in Telegram and in the webhook alike. Anything else in braces stays as you typed it.

| Placeholder | Becomes |
|---|---|
| `{{alert.name}}` | The symbol and the condition, such as `BTCUSDT crossed up 65,000` |
| `{{symbol}}` | The symbol |
| `{{exchange}}` | The provider's name, such as Binance |
| `{{interval}}` | The alert's candle length, such as `1m` |
| `{{open}}`, `{{high}}`, `{{low}}`, `{{close}}`, `{{volume}}` | That value of the candle that fired the alert, as a plain number |
| `{{time}}` | When it fired, in UTC, such as `2026-01-02T03:04:05.000Z` |

A note typed as `capture run {{symbol}} at {{close}}` reads like this when it fires:

![The alert popup with the symbol and price filled into the note](../evidence/alerts-637/alerts-popup-desktop.png)

An alert can also call a web address (a webhook), for example a Discord or Slack channel's. When it fires, the server posts the message there once, and the alert shows **Webhook: sent** or **Webhook: failed** with the reason. A note written as JSON, such as `{"content": "{{symbol}} at {{close}}"}` for Discord, is sent exactly like that; any other note is sent with the alert's details. Until the new create view ships, the webhook address is set through the [API](../DEPLOYMENT.md) or [MCP](mcp.md), not in the Alerts dialog.

## Where alerts are saved

On the server, in `alerts.json` in `VOST_DATA_DIR`, not in your browser. Back that file up with the rest of the data folder.
