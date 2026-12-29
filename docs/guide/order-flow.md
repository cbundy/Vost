# Order flow

Order flow is the trades of a market as they happen, each marked as a buy or a sell by whoever crossed the spread, and its order book: the resting buy and sell orders at each price. The Vost server reads both from the exchange and streams them to your browser. No key or setting is needed.

The [Orderbook panel](#orderbook-and-dom) shows both as a price ladder, the DOM.

## Orderbook and DOM

Choose **Orderbook** in the **Panels** menu of the chart toolbar. It shows the chart's market as a ladder: one row per price step, resting sell orders (asks) above, resting buy orders (bids) below. It only shows data; you cannot place orders from it. Drag the panel's left edge to give the columns more room.

![The DOM ladder beside a BTC chart](../evidence/order-flow-dom/order-flow-dom-ladder-desktop.png)

### The session

Everything except the resting orders is counted from the moment you open the panel on a market. Nothing from before is filled in. The count starts again when you close the panel, switch to another section or change the market; changing the timeframe keeps it. The chip row shows the session's totals, **Δ** (buy minus sell volume), **B** (bought) and **S** (sold), and, with the full-session ghost on, the time it started.

### The columns

Click a chip (**SVP**, **DELTA**, **P/S**, **PRINTS**) to show or hide its column. **COB** is always shown.

| Column | What each row shows |
|---|---|
| COB | The size resting at that price now. Longer and solid bars are the larger orders. The curve adds each side up from the best price outwards |
| SVP | Volume traded there in the session, buys then sells. The bright bar is the last 5 minutes and the faint one the whole session. A dark tick marks the busiest row |
| DELTA | Bought minus sold in the session, coloured by which was more |
| P/S | Pull and stack: resting size added (stacked) less size withdrawn (pulled) in the session. Size that left because it traded is not counted as pulled |
| PRINTS | The trades of the last 10 seconds |

The last traded price's row is boxed and tagged. The thin marks at the right edge of COB show the size at the best bid and best ask. Every fifth row has a faint price.

### Details of a row

Point at a row (tap it on a touchscreen) for a card with its resting side and size, volume (buy / sell and total), delta, pull/stack, and the number and largest of its prints.

![The details of a hovered row](../evidence/order-flow-dom/order-flow-dom-prints-row-desktop.png)

### Price step

The menu above the chips sets how much price one row covers: 1, 2, 5, 10, 25, 50 or 100 times the market's smallest price step, worked out from the order book. The choice is remembered for each market.

![The price step menu](../evidence/order-flow-dom/order-flow-dom-sizes-desktop.png)

### Scrolling and recentring

The ladder starts centred on the last price and then stays where it is, so prices do not move under your pointer. Scroll with the wheel, by dragging on a touchscreen, or with the arrow and Page keys once the ladder has the focus. The **Recentre** button (or Home) brings the last price back to the middle.

The ladder has its own price scale: its rows do not line up with the chart's price axis.

### DOM settings and themes

The gear beside **DOM** opens the settings. They are saved and apply to every market; the arrow at the top of the sheet restores the defaults, and Escape closes it.

![The DOM settings](../evidence/order-flow-dom/order-flow-dom-settings-desktop.png)

- **Columns**: the same switches as the chips.
- **Depth curves**, **Edge slivers** and **Full-session ghost** (all on at first). Without the ghost, the SVP bar is the whole session.
- **Imbalance marks** (off at first): a dot on rows where one side traded at least 3 times the other, at the left for sells and the right for buys.
- **Big-volume boxes** (off at first): a box in PRINTS around a row holding a single trade in the largest 5% of the session's (or, with fewer than 20 trades, the largest one).
- **Ladder theme**: Chart candles (the chart's up and down colours), Classic, Sunset, Ocean or Storm.

| Ocean | Light mode |
|---|---|
| ![The Ocean ladder theme](../evidence/order-flow-dom/order-flow-dom-ocean-desktop.png) | ![The ladder in light mode](../evidence/order-flow-dom/order-flow-dom-mode-light-desktop.png) |

### While there is nothing to show

"Waiting for the order book" means the book has not arrived yet (see the slower exchanges below). If the connection drops, a line above the ladder says so and the last figures stay on screen.

## Which markets have order flow

| Provider | Order flow |
|---|---|
| Binance | yes |
| Binance Perps | yes |
| Bybit | yes |
| Bybit Perps | yes |
| Coinbase | yes |
| OKX | yes |
| OKX Perps | yes |
| Kraken | yes |
| Gate | yes |
| MEXC | yes |
| Hyperliquid Perps | yes, 20 price levels a side |
| Hyperliquid Spot | yes, 20 price levels a side |
| Yahoo Finance, China and Hong Kong, CSV datasets and the demo data | no |

Trade and order sizes are in the base coin, on OKX Perps too (the exchange counts contracts; Vost converts them).

Two exchanges are slower than the rest:

- **Gate** hands out its full order book from a copy up to about a minute old, so the book can take that long to appear, and to come back after an interruption. Trades stream straight away.
- **Hyperliquid** sends its 20-level book only every few seconds, sometimes every 20 seconds, so the book lags behind its trades.

## "No order flow for this market"

This message means Vost has no trade and order book feed for the market's provider. It is not a fault and trying again will not change it. The chart and its [live candles](charts.md) work as usual. To see order flow, chart the market on one of the providers above.

## After an interruption

If the connection to the exchange drops, or an order book update goes missing, Vost fetches the whole book afresh rather than carry on from a book with holes in it. That takes a few seconds. Trades made while the connection was down are not filled in.
