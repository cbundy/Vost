# Trading

Vost has a **Paper** account for practice trading with pretend money. Nothing is ever sent to an exchange. The bottom panel shows the account and updates on its own as orders fill.

## The Trade button

**Trade**, at the top right, opens the order ticket. The arrow beside it opens a menu with **Trade settings** and **Open trading panel** (the bottom panel on Balances).

![The Trade menu](../evidence/trading-settings/trading-settings-menu-desktop.png)

## Placing an order

The ticket is for the market on the active chart and shows its latest price.

1. Pick **Buy** or **Sell**, then the type: **Market** (at once, at the current price), **Limit** (at your price or better) or **Stop** (a market order once the price reaches your stop).
2. For a limit or stop order, type its price.
3. Give the size in **USD**, with one of your four size presets or a typed amount, or as a **Quantity**. A USD amount is turned into a quantity at the latest price.
4. Optionally set a **Take-profit** and a **Stop-loss**. They become exit orders when the order fills, and filling one cancels the other.
5. Check the quantity and estimated value, then press **Buy** or **Sell**.

If the order is rejected, the ticket says why. The ticket needs a server provider: with the Demo provider or a CSV dataset it cannot send.

![The order ticket with a limit order and its exits](../evidence/trading-settings/trading-settings-ticket-limit-desktop.png)

## Confirmations

By default Vost asks before a new order, a change to an order, and closing, reversing, flattening or cancelling all. Cancelling one order does not ask. Each of these can be turned on or off in Trade settings.

A limit more than 3% through the market (a buy far above the price, a sell far below it) always asks, whatever the settings, because it would fill at a worse price. So does a limit when there is no latest price to check it against. A stop-limit is measured from its stop price. This applies to new orders and to changing an order's price. Resetting the account always asks too.

![The confirmation of a limit far through the market](../evidence/trading-settings/trading-settings-far-confirm-desktop.png)

![The Positions tab with a long and a short position](../evidence/trading-dock/trading-dock-positions-desktop.png)

## The tabs

The account's tabs come first in the bottom panel, before Backtest, Optimizer and Results. Press one to open the panel.

| Tab | What it shows |
|---|---|
| Balances | Cash, equity (cash plus what the open positions are worth now) and available cash, in USD |
| Positions | Each open position: symbol, provider, Long or Short, size, average entry, latest price and unrealized profit or loss |
| Open orders | The orders still waiting: side, type, size, price or stop price, reduce-only and when they were placed. An order placed by an AI app or the Assistant is tagged **Agent** |
| Algos | Paper has no algo orders yet |
| Trade history | Every fill, newest first, with its value, fee and realized profit or loss |
| Order history | Filled, cancelled and rejected orders, newest first, with the reason when the server refused or cancelled one. Agent orders are tagged here too |
| Funding history | Paper has no funding payments. Hidden until you turn it on |
| Portfolio | Equity, cash, realized (after fees) and unrealized profit or loss, the return on the starting balance and an equity line |

The count beside Balances, Positions and Open orders is the number of rows in each. Times are shown in the zone you picked on the [zone clock](charts.md).

## Managing positions and orders

- **Close** closes one position at the market price. **Reverse** turns it into a position of the same size the other way. **Flatten all** closes every open position, one after the other, and names any that could not be closed.
- **Cancel** removes one open order. **Cancel all** removes them all and says how many.
- Click an order's size, price or stop price to change it in place. **Enter** saves and **Escape** drops the change. If the server refuses the change, the reason appears under the order.

Which of these ask you to confirm first is set in [Trade settings](#trade-settings).

![The Open orders tab](../evidence/trading-dock/trading-dock-open-orders-desktop.png)

![The Open orders tab with an order an agent placed, tagged Agent](../evidence/trading-dock/trading-dock-agent-order-desktop.png)

![The Portfolio tab with its equity line](../evidence/trading-dock/trading-dock-portfolio-desktop.png)

## Trade settings

Open them from the menu beside **Trade**. Each change is saved at once, on the server with the account; a number is saved when you press **Enter** or leave the field. A value the server does not accept is not saved, and the reason appears under the row. The magnifier searches the rows. **Escape** closes the dialog.

![The top of Trade settings](../evidence/trading-settings/trading-settings-top-desktop.png)

![The bottom of Trade settings](../evidence/trading-settings/trading-settings-bottom-desktop.png)

| Section | Setting | What it does |
|---|---|---|
| Ask before sending | New orders, Changes, Cancels, Flatten reverse and cancel all | Which actions [ask first](#confirmations) |
| Orders | Max contracts per order | The largest quantity one order may have |
| | Max contracts per order, Micro contracts | Kept for micro futures; Paper has no futures yet |
| | Attached exits follow the position | Exits shrink when the position they protect shrinks |
| | Max order value | Blocks bigger orders, except ones that close what you hold. Empty means no limit |
| | Daily agent limit | What the orders of [AI apps and the Assistant](mcp.md#paper-orders-and-the-daily-agent-limit) may add up to per day (UTC). Above it they can only close positions |
| | Market slippage cap | An opening market order is refused when its price has moved further than this from the price you saw; closes allow 5% |
| Sound | Sound on fill | A sound (Pluck, Ping, Siren, Ringtone, Techno or Pop) and its volume, played when an order fills while Vost is open. The triangle plays it now, even with the sound off |
| Session | Keep the trading key on this browser, Pause one-click after | How long [one-click trading](#one-click-trading-session-rules) stays on |
| Chart | Size presets | The four USD amounts of the order ticket, the [price ladder](order-flow.md#trading-from-the-ladder) and the [quick trade pill](#the-quick-trade-pill) |
| | Futures size presets | Up to ten quantities, for futures |
| | Show on chart... | Orders, Positions, Fills and PnL: what the chart is to draw of the account |
| | Drag an order line to move it, Quick trade pill, One-click ladder orders | For order lines on the chart and orders on the [price ladder](order-flow.md#trading-from-the-ladder) |

With **One-click ladder orders** off, the ladder asks before every order, whatever New orders says. The others are described under [Trading on the chart](#trading-on-the-chart).

![Show on chart](../evidence/trading-settings/trading-settings-show-on-chart-desktop.png)

### One-click trading session rules

One-click orders are turned on with the **Trade** switch of the [price ladder](order-flow.md#trading-from-the-ladder). Whether it is on belongs to one browser and is never sent to the server.

- With **Keep the trading key on this browser** on, it is remembered across visits for up to 180 days. With it off, you turn it on again each time you open or reload Vost.
- It turns off after the **Pause one-click after** time with no activity (mouse or keyboard) in any Vost tab. Time with Vost closed counts too.

## Trading on the chart

You can also trade from the Orderbook panel: see [Trading from the ladder](order-flow.md#trading-from-the-ladder).

A chart of a server market shows the Paper account's rows for that market. Each chart in a [layout](layouts.md) shows its own. Nothing is drawn with the Demo provider or a CSV dataset.

- **Order lines** are dashed, one for each open order, with its side, type, size and an **x**. An order placed by an AI app or the Assistant says **Agent**. A stop-limit order has two lines, its stop and its limit, until the stop is reached.
- The **position line** is solid, at the average entry price, with Long or Short, the size and the unrealized profit or loss. In [replay](replay.md) the profit or loss is the live one, not that of the replayed price.
- **Fill marks** are small triangles on the bar of each fill: pointing up under the price for a buy, down above it for a sell.

Turn each of these on or off under **Show on chart** in Trade settings.

![Order lines, the position line and fill marks](../evidence/trading-chart/trading-chart-lines-desktop.png)

### Moving and cancelling an order

Drag an order line, or its label, up or down to change its price. **Escape** during the drag puts it back. When you let go, Vost asks before changing the order (if **Changes** is on under Ask before sending). Turn **Drag an order line to move it** off to keep the lines in place. Press the **x** on a label to cancel its order.

![Confirming an order moved on the chart](../evidence/trading-chart/trading-chart-move-confirm-desktop.png)

### Buying and selling at a price

Right-click the chart to place an order at the price under the pointer, sized with your first size preset. Below the latest price the menu offers a **buy limit** and a **sell stop**, above it a **sell limit** and a **buy stop**: the other two would fill at once.

![The Trade items of the right-click menu](../evidence/trading-chart/trading-chart-menu-below-desktop.png)

### The quick trade pill

Turn on **Quick trade pill** in Trade settings to get **Sell** and **Buy** buttons under the chart's legend. Pick one of your four size presets, then press a button to send a market order at the current price.

![The quick trade pill](../evidence/trading-chart/trading-chart-pill-desktop.png)

The menu and the pill ask before sending as your [confirmations](#confirmations) say.

## The Paper menu and reset

The **Paper** button at the right of the panel shows the account's equity and cash. **Reset paper account...** asks first, then deletes all positions, orders and history and puts the balance back to 100,000 USD.

![The Paper menu](../evidence/trading-dock/trading-dock-paper-menu-desktop.png)

## Choosing tabs

The button beside **Paper** opens **Show tabs**, where you turn Funding history, Order history and Portfolio on or off. The choice is saved on the server with your other settings.

![The Show tabs menu](../evidence/trading-dock/trading-dock-show-tabs-desktop.png)

## When trading is limited

- With the Demo provider or a CSV dataset on the active chart, the tabs still list the account and say **Paper trading needs a server provider**. Pick Binance, Coinbase or another exchange.
- If the server cannot save to its data folder, a banner says so and every action is switched off. Check `VOST_DATA_DIR` (see [deployment](../DEPLOYMENT.md)).
- If the server cannot be reached, the tabs say **Trading is unavailable** and keep retrying. Actions are switched off until the connection is back.

## Where the account is saved

On the server, in `VOST_DATA_DIR`, not in your browser, so every browser sees the same account. Back that folder up to keep it.
