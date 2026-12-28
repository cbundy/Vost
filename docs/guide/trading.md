# Trading

Vost has a **Paper** account for practice trading with pretend money. Nothing is ever sent to an exchange. The bottom panel shows the account and updates on its own as orders fill.

There is no order button or ticket in the page yet: the panel shows the account and lets you manage the orders and positions it already holds.

![The Positions tab with a long and a short position](../evidence/trading-dock/trading-dock-positions-desktop.png)

## The tabs

The account's tabs come first in the bottom panel, before Backtest, Optimizer and Results. Press one to open the panel.

| Tab | What it shows |
|---|---|
| Balances | Cash, equity (cash plus what the open positions are worth now) and available cash, in USD |
| Positions | Each open position: symbol, provider, Long or Short, size, average entry, latest price and unrealized profit or loss |
| Open orders | The orders still waiting: side, type, size, price or stop price, reduce-only and when they were placed |
| Algos | Paper has no algo orders yet |
| Trade history | Every fill, newest first, with its value, fee and realized profit or loss |
| Order history | Filled, cancelled and rejected orders, newest first, with the reason when the server refused or cancelled one |
| Funding history | Paper has no funding payments. Hidden until you turn it on |
| Portfolio | Equity, cash, realized (after fees) and unrealized profit or loss, the return on the starting balance and an equity line |

The count beside Balances, Positions and Open orders is the number of rows in each. Times are shown in the zone you picked on the [zone clock](charts.md).

## Managing positions and orders

- **Close** closes one position at the market price. **Reverse** turns it into a position of the same size the other way. **Flatten all** closes every open position, one after the other, and names any that could not be closed.
- **Cancel** removes one open order. **Cancel all** removes them all and says how many.
- Click an order's size, price or stop price to change it in place. **Enter** saves and **Escape** drops the change. If the server refuses the change, the reason appears under the order.

Closing, reversing, flattening and changing an order ask you to confirm first. Cancelling does not.

![The Open orders tab](../evidence/trading-dock/trading-dock-open-orders-desktop.png)

![The Portfolio tab with its equity line](../evidence/trading-dock/trading-dock-portfolio-desktop.png)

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
