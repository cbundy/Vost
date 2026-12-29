# Alerts

A price alert fires when the price meets your conditions, by default once. The Vost server stores alerts and watches prices around the clock, so an alert fires even with every browser tab closed.

Alerts live in the **Alerts** panel, a section of the side panel on the right of the screen (on a narrow screen, a drawer or a sheet from the bottom). Open it with the alarm clock (**Alerts**) in the top bar, or from the **Panels** menu.

![The Alerts panel with a triggered alert on its History tab](../evidence/alerts/alerts-history-desktop.png)

## Adding an alert

- **Alert me when...** at the top of the panel opens **Create alert**. **Back** returns to the list.
- The **+** button lists what you can alert on. **Price** opens the same view. The chart's indicators are listed too, greyed out: there is no alert for them yet.
- **Suggested for this chart** offers the next round level above the last price. **Add** creates a Crossing alert there at once.
- Right-click the chart and choose **Add alert at** the price you clicked. The view opens with that price as the target.

The alert is for the chart's own market: switch the chart first to alert on another symbol or provider. It checks the candles of the chart's interval, which must be one the provider offers itself; on a built or custom interval the view names the ones to switch to.

![The Create alert view, with the symbol's current price and a target](../evidence/alerts/alerts-create-desktop.png)

## Conditions, triggers, expiry and pause

The view holds, from the top:

- **Condition**: Crosses above, Crosses below, Crossing, Greater than, Less than (each with a **Target price**, and chips that set it 0.5% to 10% above the current price), Entering, Exiting, Inside or Outside channel (**Upper** and **Lower**), Moving up or Moving down (**Percent** over a number of **Bars**). **Add condition** adds up to five, which must all be true on the same candle.
- **Check**: **Instantly**, on every price update, or **On candle close**, on finished candles only.
- **Trigger**: Once only, Once per bar, Once per bar close or Every time.
- **Expiration**: 1 hour to 60 days (the default), or Never.
- **Notify via**: **Toast** (the popup), **Email** (off until the server has email set up) and **Webhook** with its address.
- **Sound**: the sound the alert plays.
- **Notes (optional)**: the default message, or a **Custom message** of up to 2000 characters. **Insert** puts in a ready-made Discord, Telegram or JSON format, or a [placeholder](#placeholders-and-webhooks) where the cursor is.

A line under the conditions words what you chose. **Create alert** stays off while a field is wrong, and says what to fix. **Escape** closes an open menu, then the view.

![A second condition and the list of conditions](../evidence/alerts/alerts-condition-list-desktop.png)

![The panel's add menu](../evidence/alerts/alerts-add-menu-desktop.png)

![The chart right-click menu](../evidence/alerts/alerts-menu-desktop.png)

Alerts need a provider that the server fetches (an exchange or Yahoo); the Demo provider and CSV data cannot have alerts, and the panel says so. The exchanges are watched on their live stream; Yahoo, which has none, is polled every `VOST_ALERT_POLL` seconds (60 by default).

## Managing alerts

**Active** lists the active and paused alerts, **History** the triggered and expired ones with how many times each fired and when it last did. Both list the newest first. A row shows the symbol, provider, interval, condition (such as "Price is above 49,750.9"), status and note.

- **Pause** stops an alert from being checked and **Resume** starts it again.
- **Edit** opens the same view filled with the alert, for every option of it. **Save** keeps its expiry unless you pick another. For a triggered, expired or paused alert the button is **Save and re-arm**, which arms it again.
- **Delete** removes one alert. The bin beside the search removes every alert of the open tab, after asking.
- **Search alerts** matches the symbol and the note.
- The gear holds the Telegram line and the **Sound** switch.
- The footer counts the active, paused and all alerts.

![The panel with its suggestion and no alerts yet](../evidence/alerts/alerts-empty-desktop.png)

![The Edit alert view of an alert with two conditions](../evidence/alerts/alerts-edit-desktop.png)

A row shows a **Paused** or **Expired** badge for such alerts, and an alert that fires more than once and stays active shows its latest firing. Alerts can also be made through the [API](../DEPLOYMENT.md#health-checks--updates) or [MCP](mcp.md).

## When one fires

The inbox always gets a line. A popup shows **Alert fired** with the alert, **Open alerts** and **Dismiss**, unless the alert's **Toast** switch is off. The alert's own sound plays (the chime if it has none), with or without the popup, while the **Sound** switch in the panel's gear is on.

![The alert popup, with the symbol and price filled into the note](../evidence/alerts/alerts-popup-desktop.png)

## Telegram

Set `VOST_TELEGRAM_BOT_TOKEN` and `VOST_TELEGRAM_CHAT_ID` on the server and every alert that fires also sends one Telegram message. The gear of the Alerts panel says **Telegram is on** and has a **Send test message** button to check the setup; with the variables unset it says Telegram is off and names them. See [deployment](../DEPLOYMENT.md) for the variables.

## Placeholders and webhooks

Words in double braces in a custom message are filled in when the alert fires, in the popup, in Telegram and in the webhook alike. Anything else in braces stays as you typed it.

| Placeholder | Becomes |
|---|---|
| `{{alert.name}}` | The symbol and the condition, such as `BTCUSDT crossed up 65,000` |
| `{{symbol}}` | The symbol |
| `{{exchange}}` | The provider's name, such as Binance |
| `{{interval}}` | The alert's candle length, such as `1m` |
| `{{open}}`, `{{high}}`, `{{low}}`, `{{close}}`, `{{volume}}` | That value of the candle that fired the alert, as a plain number |
| `{{time}}` | When it fired, in UTC, such as `2026-01-02T03:04:05.000Z` |

A note typed as `capture run {{symbol}} at {{close}}` reads `capture run BTCUSDT at 62700.048` when it fires, as in the popup above.

An alert can also call a web address (a webhook), for example a Discord or Slack channel's. When it fires, the server posts the message there once, and the alert shows **Webhook: sent** or **Webhook: failed** with the reason. A note written as JSON, such as `{"content": "{{symbol}} at {{close}}"}` for Discord, is sent exactly like that; any other note is sent with the alert's details. Set the address under **Webhook** in the view.

## Where alerts are saved

On the server, in `alerts.json` in `VOST_DATA_DIR`, not in your browser. Back that file up with the rest of the data folder.
