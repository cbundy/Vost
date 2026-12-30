# Order flow

Order flow is the trades of a market as they happen, each marked as a buy or a sell by whoever crossed the spread, and its order book: the resting buy and sell orders at each price. The Vost server reads both from the exchange and streams them to your browser. No key or setting is needed.

The [Orderbook panel](#orderbook-and-dom) shows both as a price ladder, the DOM. The [Order Book Heatmap](#order-book-heatmap) draws the order book over time on the chart. The [Volume Footprint](#volume-footprint) chart type splits each candle into the volume bought and sold at each price. [Tape](#tape) draws each trade on a live one-second chart.

## Orderbook and DOM

Choose **Orderbook** in the **Panels** menu of the chart toolbar. It shows the chart's market as a ladder: one row per price step, resting sell orders (asks) above, resting buy orders (bids) below. You can also [trade from it](#trading-from-the-ladder) on the Paper account. Drag the panel's left edge to give the columns more room.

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

### Trading from the ladder

The row under the **DOM** title has a **Trade** switch, a menu with your four size presets and a gear that opens [Trade settings](trading.md#trade-settings). Every order placed here is a [Paper order](trading.md); nothing goes to an exchange.

![The order size menu in the DOM header](../evidence/trading-dom/trading-dom-sizes-desktop.png)

With **Trade** on, a click (or a tap) on the **left half** of a row buys at that row's price and on the **right half** sells, for the chosen amount in USD. The row under the pointer shows what each half sends:

| Half | Below the last price | At the last price | Above the last price |
|---|---|---|---|
| Left | Buy limit | Buy limit | Buy stop |
| Right | Sell stop | Sell limit | Sell limit |

So a click never places a limit through the market. Before the first trade arrives there is no last price: the order is a limit and Vost always asks about it.

![The two halves of a hovered row](../evidence/trading-dom/trading-dom-armed-desktop.png)

A click sends at once only with **One-click ladder orders** on and **New orders** off under Ask before sending; otherwise Vost [asks first](trading.md#confirmations). On a touchscreen, dragging still scrolls the ladder and places nothing. **Trade** turns itself off under the [one-click session rules](trading.md#one-click-trading-session-rules). It and the size menu are unavailable while trading is.

![Confirming an order clicked on the ladder](../evidence/trading-dom/trading-dom-confirm-desktop.png)

#### Your orders and position on the ladder

Each open order of the market shows on the row of its price, in the colour of its side, with its type and size; a stop-limit order shows on both its stop and its limit until the stop is reached. The position shows on the row of its average entry price as **Long** or **Short**, in a dashed box. With a wider [price step](#price-step), a row stands for every price in it.

- Press the **x** on an order (or the order itself) to cancel it. It asks first if **Cancels** is on.
- Drag an order to another row to change its price. It asks first if **Changes** is on; **Escape** during the drag puts it back. Turning **Drag an order line to move it** off stops this.

Both work whether **Trade** is on or off.

![An order on the ladder after it was moved, with the position](../evidence/trading-dom/trading-dom-moved-desktop.png)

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

## Order Book Heatmap

Press **Indicators** in the chart toolbar, choose **Order Book Heatmap**, then **+ Add to chart**. The chart then shows, behind the candles, how much size rested at each price, second by second. It only shows data.

![The Order Book Heatmap behind the candles of a 1-minute BTC chart](../evidence/order-flow-heatmap/order-flow-heatmap-bands-desktop.png)

**History starts when you add it and covers at most the last hour.** Nothing from before is filled in. The history is kept while the heatmap is on the chart: changing the timeframe keeps it, and so does hiding it with the eye, which goes on collecting. Changing the market, removing the heatmap or reloading the page starts again.

Each column is one second, placed by its time, so on a long timeframe an hour takes up very little width: a 1-minute chart, zoomed in, shows it best. Because a bar is centred on its opening time, the latest seconds reach into the space to the right of the last bar. In replay, nothing after the replayed bar is drawn.

### Reading the colours

The stronger the colour, the more size rested there. Buy and sell orders are drawn alike; the price tells them apart. The full colour stands for the size that only the largest 2% of price rows in the history exceed, so one very large wall does not wash out everything else. A row is the market's smallest price step, or 2, 5, 10, 25, 50 or 100 times it when the book is too wide; very distant orders are left out. After the connection drops, the history stays, with a gap until the book returns.

### Still loading and Retry

Until the order book arrives, the heatmap's row in the chart legend shows **Still loading** with the seconds waited. **Retry** connects again and restarts the count. Some exchanges are [slower than others](#which-markets-have-order-flow).

![The legend row while the order book is loading](../evidence/order-flow-heatmap/order-flow-heatmap-loading-desktop.png)

On a market without order flow the row says "No order flow for this market".

### Colour and opacity

The heatmap's settings (the gear in its legend row) have one row, **Heat**, on the **Style** tab: its colour, its opacity, and a checkbox that stops drawing it.

![The Heat row of the Style tab](../evidence/order-flow-heatmap/order-flow-heatmap-style-desktop.png)

## Volume Footprint

Press the chart type button in the chart toolbar (**More** first on a small phone) and choose **Volume Footprint**, below the other types. Each candle then becomes a column of price rows: the volume **sold** in each row left of the bar's centre and the volume **bought** right of it, with a thin candle at the left (the [footprint settings](#footprint-settings) change how it draws). Buy and sell go by whoever crossed the spread. It only shows data.

![Volume Footprint on a 1-minute BTC chart: rows of sell and buy volume beside each candle](../evidence/order-flow-footprint/order-flow-footprint-rows-desktop.png)

**It fills the bars already on screen** from the exchange's recent trades, and then keeps collecting live ones. It keeps collecting through a change of timeframe; changing the market or the chart type, or reloading the page, starts again.

### How far back it goes

| Exchange | Trade history |
| --- | --- |
| Binance, Binance Perps, Coinbase, OKX, OKX Perps, Kraken, Gate, MEXC | the last 24 hours |
| Bybit Perps | the latest 1000 trades |
| Bybit | the latest 60 trades |
| Hyperliquid Perps, Hyperliquid Spot | the latest 10 trades |

Bybit and Hyperliquid give out only their latest trades, so on those markets the footprint fills little more than the newest bar or two before live trades take over.

The newest bars fill first. Bars older than the footprint reaches are shaded and labelled **No footprint**, at every zoom; the bar where it begins shows only the part it has.

![Zoomed out: the bars older than the trade history are shaded and labelled No footprint](../evidence/order-flow-footprint/order-flow-footprint-candles-desktop.png)

Once live trades arrive, the **Volume Footprint** row of the chart legend says where the history stands. Press it for the details.

- **Loading history** - earlier bars are still being filled.
- **Since** a date and time - the footprint goes back to then.
- **History incomplete** - loading stopped short, because the exchange refused a request or because a great many trades had been loaded. The details give the reason and **Retry**, which goes on from where it stopped. Live trades are not affected.
- **Live only** - the exchange has no trade history yet.

![The History details of the legend row](../evidence/order-flow-footprint/order-flow-footprint-history-desktop.png)

![History incomplete, with Retry](../evidence/order-flow-footprint/order-flow-footprint-history-incomplete-desktop.png)

### Reading the rows

- The stronger the shade, the more traded there, against the bar's largest figure. Buys take the chart's up colour and sells its down colour, unless the [Colors tab](#footprint-colors) sets others.
- The height of a row follows the price scale: zoom in on prices and each row covers a narrower range.
- When rows or bars are too small for figures, they become bars whose length is the volume. Zoomed out further, the chart shows plain candles; zoom in on time to get the rows back.
- Point at a row (press and hold on a touchscreen) for its price range, buy and sell volume, delta (buy minus sell) and number of trades.

![The details of a hovered row](../evidence/order-flow-footprint/order-flow-footprint-inspector-desktop.png)

Volumes are in the base coin, or in USD with **Unit** set to USD.

### Footprint settings

Press the gear on the **Volume Footprint** row of the chart legend. Every change shows on the chart at once, is saved with the chart and its layouts, and each setting has a **?** that explains it. The **General**, **Profile**, **Imbalance**, **Filters** and **Colors** tabs hold the settings below.

![The General tab of the footprint settings](../evidence/order-flow-footprint/order-flow-footprint-settings-desktop.png)

#### Footprint data

- **Unit** - count volume in the base coin (the default) or in USD, the value of each trade at its price. Rows, cells, stats rows and the hover card all follow it.
- **Big trades only** - off by default. On, only single trades of at least **Min cell volume** are counted, measured by **Threshold unit**: their value (Notional (USD)) or their size (Coin). Turning it off brings every collected trade back.

![Big trades only, with its threshold](../evidence/order-flow-footprint/order-flow-footprint-big-trades-desktop.png)

#### Footprint display

- **Display mode** - **Split** (the default) puts selling and buying side by side. **Delta** draws one bar per price, buying minus selling: right in the buy colour when positive, left in the sell colour when negative. **Total** draws one bar per price for buying and selling together. **Cluster** prints that total in a grid of shaded cells.
- **Split rows by** - **Time** divides each row into four parts, left to right, by when in the bar the trades happened. Numbers are left out; point at a row for its figures.
- **Row size** - **Auto** follows the zoom; or fix it at 1 to 1000 ticks. When the rows of a fixed size get too low to read, the chart shows plain candles.
- **Show hover inspector** - turns the card of a hovered row on or off.
- **Candle** and **Candle Position** - the chart's candle, a thin one or none; at the left, at the right, or faintly behind the rows.
- **Classic Presets** - **Apply** sets Split, no time split, automatic rows, the chart candle at the left and no stats rows. Unit, big trades, the inspector and the Profile, Imbalance, Filters and Colors tabs stay.

![Delta mode: one bar per price](../evidence/order-flow-footprint/order-flow-footprint-delta-desktop.png)

![Total mode](../evidence/order-flow-footprint/order-flow-footprint-total-desktop.png)

![Cluster mode](../evidence/order-flow-footprint/order-flow-footprint-cluster-desktop.png)

![Rows split by time](../evidence/order-flow-footprint/order-flow-footprint-time-desktop.png)

#### Footprint stats rows

Each chip turned on adds one row of numbers at the bottom of the price pane, under every footprint bar. All are off by default.

- **Volume**, **Buy**, **Sell** - the bar's traded volume, and each side of it.
- **Mid**, **Range** - halfway between the candle's high and low, and the distance between them.
- **Delta**, **Delta %** - buying minus selling, and that as a share of the volume.
- **Cum delta** - the running total of delta from the oldest footprint bar.
- **Delta change** - delta minus the previous collected bar's.
- **POC Price** - the price of the row with the most volume.
- **Vol Above POC** - the volume of the rows above that one.

![The Delta and Cum delta stats rows](../evidence/order-flow-footprint/order-flow-footprint-stats-desktop.png)

#### Footprint profile

The **Profile** tab marks where each bar traded most. A bar's **point of control** (POC) is its price row with the most volume, the lowest of equals. Its **value area** is the rows around the point of control holding a share of the bar's volume: **value area high** (VAH) is its top and **value area low** (VAL) its bottom. By default the POC row is outlined in amber, VAH and VAL are lines, and unfinished auctions are marked in orange.

![A footprint with each bar's point of control and value area, naked extensions, the total profile at the right and the latest levels on the price scale](../evidence/order-flow-footprint/order-flow-footprint-levels-desktop.png)

![The Profile tab of the footprint settings](../evidence/order-flow-footprint/order-flow-footprint-profile-desktop.png)

- **Show Value** - on by default. Off, the cells keep their shade without numbers.
- **Show total profile** - one volume profile of all the bars on screen at the right edge of the chart, its point of control in amber.
- **Background** - shades each bar's column over the prices it traded at.
- **Value Area** - the share of a bar's volume its value area holds, 1 to 100 percent; 70 by default.
- **Show levels on price scale** - labels the latest footprint bar's POC, VAH and VAL on the price scale. The POC label is the lowest price of its row, as **POC Price** is in the stats rows.
- **Point of Control (POC)** - shows it or not. **Thickness** sets its line width, 1 to 4 pixels. **Outline** frames its row; off, a line runs through the row instead.
- **Value Area High (VAH)** and **Value Area Low (VAL)** - show each line or not.
- **Naked extension**, one each for POC, VAH and VAL - a level no later bar has traded at is "naked". It is extended to the right until the first later bar that trades at it (for the POC, anywhere in its row), and otherwise to the newest bar.

- **Unfinished auctions** - on by default. A bar's auction is unfinished at an end when its highest or lowest price row had both buying and selling; a solid mark runs along that edge of the bar. **Color** sets the color of the marks, orange by default.
- **Highlight**, under **Largest & Smallest Row** - picks out in each bar the price row with the most volume (**Largest**, a faint fill), the one with the least (**Smallest**, an outline) or **Both**; **Off** by default. Of rows with equal volume the lowest is taken, and a row that is both is filled.

![The lower part of the Profile tab, with the unfinished auction and highlight settings](../evidence/order-flow-footprint/order-flow-footprint-profile-auctions-desktop.png)

![A footprint with unfinished auctions marked in orange and each bar's largest and smallest rows highlighted](../evidence/order-flow-footprint/order-flow-footprint-auctions-desktop.png)

Levels and marks follow the row size, so zooming on prices can move them by a row.

- **Liquidation markers**, under **Liquidations** - off by default. On, each position the exchange closes by force is a dot at its price in its bar: in the sell colour, at the left, for a long closed (a forced sell), and in the buy colour, at the right, for a short closed (a forced buy). The larger its value in USD, the larger the dot, compared with the largest on screen. **Big trades only** does not filter them.

Liquidations are on [Binance Perps, Bybit Perps and OKX Perps](#which-markets-have-order-flow); on any other market the switch is greyed out and says "Not available for this market". Only liquidations from the moment you open the chart are shown: earlier bars have none, even where the footprint is filled from the trade history. Binance sends at most one liquidation per second per market (the largest of that second), so a burst shows fewer dots than there were liquidations. Bybit and OKX give the bankruptcy price of the position, which can lie beyond the prices that traded.

![The Liquidation markers switch at the bottom of the Profile tab](../evidence/order-flow-footprint/order-flow-footprint-profile-liquidations-desktop.png)

![A footprint on a perpetual market with liquidation dots at their prices](../evidence/order-flow-footprint/order-flow-footprint-liquidations-desktop.png)

![On a spot market the switch is greyed out: Not available for this market](../evidence/order-flow-footprint/order-flow-footprint-liquidations-unavailable-desktop.png)

#### Footprint imbalance

An **imbalance** is buying or selling at a price that far outweighs the other side. A strip marks it: in the imbalance buy colour at the right edge of the row for buying, in the imbalance sell colour at the left edge for selling. Until you [set others](#footprint-colors), these are the buy and sell colours. In **Split** mode the imbalanced side's cell also takes its strongest shade.

![A footprint with imbalance strips and stacked imbalance zones](../evidence/order-flow-footprint/order-flow-footprint-imbalance-desktop.png)

![The Imbalance tab of the footprint settings](../evidence/order-flow-footprint/order-flow-footprint-imbalance-tab-desktop.png)

- **Imbalance** - on by default. Off, none of it is drawn.
- **Stacked imbalances** - where at least this many rows next to each other in price are imbalanced on the same side, a faint zone in that side's colour covers them. 0 (the default) draws none; up to 20.
- **Color text** - writes the numbers of imbalanced cells in the imbalance buy or sell colour. Outside Split mode a row has one number, which keeps the text colour when both sides are imbalanced.
- **Naked extension** - extends each stacked zone to the right until a later bar returns to any of its prices, and otherwise to the newest bar. It needs **Stacked imbalances** above 0.
- **Ratio** - how many times larger one side must be; 3 by default, above 1 and up to 100.
- **Skip zero values** - on by default: a price with nothing on the other side is never imbalanced. Off, any volume over nothing counts.
- **Method** - **Diagonal** (the default) compares buying at a price with selling one row below, and selling with buying one row above. **Horizontal** compares the two sides of the same row.
- **Minimum Volume** - the least volume an imbalanced side needs, in the **Unit** of the General tab (coin or USD). Changing the unit does not convert the number.
- **Cluster search** - **Open scanner** searches the footprint's cells. See [Footprint cluster search](#footprint-cluster-search).

Rows split by time are judged by the whole row's figures.

![Color text on: the numbers of imbalanced cells in the imbalance colours](../evidence/order-flow-footprint/order-flow-footprint-imbalance-text-desktop.png)

![Naked extension on: stacked zones carried to the right until price returns](../evidence/order-flow-footprint/order-flow-footprint-imbalance-naked-desktop.png)

#### Footprint cluster search

Cluster search finds **cells** of the footprint (one price row of one bar) that meet your conditions, lists them and rings them on the chart. Open it with **Open scanner** on the Imbalance tab of the footprint settings.

![Cluster search with one condition and the Try one examples](../evidence/cluster-search/cluster-search-one-condition-desktop.png)

A new search starts with one condition. **Try one** fills in an example: stacked buy imbalances, stacked sell imbalances, unfinished auctions, or large delta cells (with a minimum taken from the cells now loaded). Each condition has a type and a side (**Any side**, **Buy** or **Sell**):

- **Volume** - at least **Min volume** traded at the price, in the footprint's **Unit**: the buying for Buy, the selling for Sell, both together for Any side.
- **Delta** - buying minus selling is at least **Min delta** for Buy, selling minus buying for Sell, either for Any side.
- **Imbalance** - the cell is [imbalanced](#footprint-imbalance) at the condition's **Ratio**. **Method**, **Skip zero values** and **Minimum Volume** are those of the Imbalance tab.
- **Stacked imbalances** - the cell is in a run of at least **Min stack** imbalanced rows next to each other on one side.
- **Unfinished auction** - the bar's top row (Buy) or bottom row (Sell) traded on both sides.

![The list of condition types](../evidence/cluster-search/cluster-search-type-list-desktop.png)

**+ Condition** adds a condition and **+ OR group** adds a group. A group asks for all of its conditions (AND) or any of them (OR), and with two or more groups you also choose between all groups and any group. The sentence underneath reads your search back to you.

![Two groups of conditions and the sentence that writes them out](../evidence/cluster-search/cluster-search-groups-desktop.png)

Choose **Visible range** (the bars on screen) or **Loaded range** (every bar the footprint holds trades for, the default) and press **Scan**. Cells are judged at the row size the chart draws at when you press it. **Cancel** stops a long scan and keeps the earlier results.

![A scan in progress with Cancel](../evidence/cluster-search/cluster-search-scanning-desktop.png)

The results list each hit's time, price and the condition it met, up to the first 2000. Each hit is ringed on the chart. Click one to centre the chart on its bar. **Clear** removes the list and the rings, as does closing the dialog or changing the market or timeframe.

![The hits of a scan](../evidence/cluster-search/cluster-search-results-desktop.png)

![The ringed cells of a picked hit, at the centre of the chart (the dialog is left out of this picture)](../evidence/cluster-search/cluster-search-jumped-desktop.png)

**Extend scan (500 bars)** loads 500 older bars, fetches their trades and adds the hits of the newly covered bars. After a **Visible range** scan, bars that were already loaded off screen are not searched: scan the **Loaded range** for those. It is greyed out, with the reason under the results, when the exchange serves no older trades, the footprint is full or the chart cannot load older bars. How far back trades go depends on the exchange.

![After Extend scan: more bars scanned, and the exchange has no older trades](../evidence/cluster-search/cluster-search-extended-desktop.png)

**Presets** keeps searches by name: type a name and **Save** (an existing name is overwritten), pick one to load it, **Rename** or **Delete** the picked one.

![The presets panel](../evidence/cluster-search/cluster-search-presets-desktop.png)

#### Footprint filters

The **Filters** tab clears small figures off the chart. It changes only what is drawn: every trade still counts towards the totals, the shading, the point of control and value area, the imbalances, the stats rows, the total profile and the hover card. Both thresholds are in the **Unit** of the General tab (coin or USD), and changing the unit does not convert them.

- **Hide cells below** - leaves out each cell whose figure is under this volume: each side by itself in **Split** mode, the difference in **Delta**, the total in **Total** and **Cluster**. Rows split by time are judged part by part. 0 (the default) hides none.
- **Hide values below** - keeps the cell and its shade but writes no number when its figure is under this volume. 0 (the default) hides none.

![The Filters tab of the footprint settings](../evidence/order-flow-footprint/order-flow-footprint-filters-tab-desktop.png)

![A footprint with small cells and small numbers hidden](../evidence/order-flow-footprint/order-flow-footprint-filters-desktop.png)

#### Footprint colors

The **Colors** tab sets the colours of the footprint. A colour you have not set follows the chart's theme.

- **Buy** and **Sell** - the cells, the stats rows, the liquidation dots and the buy, sell and delta figures of the hover card. The candle beside each footprint keeps the chart's candle colours.
- **POC** - the point of control, its naked extension, its price scale label and its row in the total profile.
- **Value area** - the VAH and VAL lines, their naked extensions and price scale labels.
- **Imbalance buy** and **Imbalance sell** - imbalance strips, stacked zones, their naked extensions and the numbers written with **Color text**. Until set, they follow **Buy** and **Sell**.
- **Text** - the numbers written in the cells.
- **Reset colors** - puts all seven back to following the theme.

![The Colors tab of the footprint settings](../evidence/order-flow-footprint/order-flow-footprint-colors-tab-desktop.png)

![A footprint with its own buy, sell and point of control colours](../evidence/order-flow-footprint/order-flow-footprint-colors-desktop.png)

![The footprint after Reset colors, in the theme's colours again](../evidence/order-flow-footprint/order-flow-footprint-colors-reset-desktop.png)

### While it is waiting

Until a trade arrives, the **Volume Footprint** row of the chart legend shows **Waiting on network** with the seconds waited. Press it for the details, **Retry** (connects again) and **Switch to Candle**.

![The footprint waiting for its first trade](../evidence/order-flow-footprint/order-flow-footprint-waiting-desktop.png)

On a [market without order flow](#which-markets-have-order-flow) the row says "No order flow for this market" and the chart shows plain candles.

## Tape

Tape is a live one-second chart of the market's trades, each drawn as a print at its time and price: the chart's up colour for a buy, its down colour for a sell, larger for a larger trade. Turn it on with **Tape** in the chart toolbar, or with **Tape** at the foot of the [interval picker](timeframes.md). Both are there only for a [market with order flow](#which-markets-have-order-flow); on a phone, swipe the toolbar row to reach the button.

![Tape on a BTC market: trade prints over one-second bars, the bid and ask lines, the order book parts at the right edge and the Orderbook panel](../evidence/order-flow-tape/order-flow-tape-on-desktop.png)

Around the prints, the order book is drawn as it changes:

- **Bid/ask lines**: a line at the best bid (up colour) and one at the best ask (down colour), with their prices on the price scale.
- **Live edge strip**: the thin column at the far right. Its height is the volume of the last 5 seconds, buys under sells, against the busiest 5 seconds since Tape turned on. It is empty when nothing traded in that time.
- **Depth curves**: beside the strip, the resting size added up from the best price outwards, one curve for the bids and one for the asks. The further left a curve reaches, the more size rests between the best price and there. Both are scaled to the larger of the two on screen.
- **Delta and pull/stack slivers**: two columns of small marks, one mark per price. The left one is buys minus sells; the right one is resting size stacked (added) minus pulled (cancelled, not traded). A mark takes the up colour when positive and the down colour when negative, and its length is against the largest on screen. Both count from when you turned Tape on and start again when you change market.

Turning Tape on also opens the [Orderbook panel](#orderbook-and-dom) when the side panel is closed. A panel you already have open is left as it is, and on a phone nothing opens.

Tape takes the chart's place and leaves it as it was: press **Tape** again, or pick any interval, and you are back on the same chart. Switching to a market without order flow turns it off too. Indicators and drawings are not shown in Tape.

Bars and prints start when you turn Tape on (or from what an open Orderbook panel or heatmap has already received) and cover at most the last hour; the newest 5,000 trades are drawn as prints. A second without a trade is a flat bar, so time runs evenly. "Waiting for trades" means none has arrived yet; a lost connection is named in the same place.

### Tape settings

The gear beside **Tape** opens the settings. They are saved and apply to every chart; **Reset all** restores the defaults, and Escape closes them.

![The Tape settings](../evidence/order-flow-tape/order-flow-tape-settings-desktop.png)

- **Tape**: on or off for this chart.
- **Speed**: Slow, Normal or Fast, which is how wide a second is drawn and so how much time fits.
- **Print style**: Heat (brighter with size), Sphere (a shaded ball), Flat (a flat disc), Comet (a disc with a short tail back to the previous print) or Sizes (the size written as the print).
- **Size**: 0.5x to 3x.
- **Min print size**: smaller trades, in the base coin, are not drawn; they still count in the bars and volume. 0 draws every trade.
Under **On the chart**, each part can be switched off:

- **Bid/ask lines**, **Live edge strip**, **Depth curves** and **Delta and pull/stack slivers**: the order book parts described above.
- **Size labels**: write the size beside the largest prints.
- **Candles**: show the one-second bars under the prints.
- **Microstructure mode**: off at first. Zoom in far enough (mouse wheel or pinch) and the chart marks the fractions of a second: faint lines with labels such as `.250` above the volume, in finer steps the further you zoom, from every half second down to every 10 ms. The legend shows a **Microstructure** tag, and the time under the pointer reads to the millisecond. The whole seconds have no line of their own.

Under **Workspace**:

- **Auto-open DOM panel**: turning Tape on opens the Orderbook panel if the side panel is closed.

Under **Microstructure sensitivity**, the slider sets how far you must zoom in before Microstructure mode engages: **Low** only when zoomed far in, **High** already at a little zoom. The line under it says whether it is engaged at this zoom.

![Microstructure engaged: lines at each quarter second, the Microstructure tag and the time to the millisecond in the legend](../evidence/order-flow-tape/order-flow-tape-micro-desktop.png)

The **?** beside a setting says what it does.

| Comet | Sizes, at Fast |
|---|---|
| ![The Comet print style](../evidence/order-flow-tape/order-flow-tape-comet-desktop.png) | ![The Sizes print style](../evidence/order-flow-tape/order-flow-tape-sizes-desktop.png) |

## Which markets have order flow

| Provider | Order flow | Liquidations |
|---|---|---|
| Binance | yes | no |
| Binance Perps | yes | yes, at most one a second per market |
| Bybit | yes | no |
| Bybit Perps | yes | yes |
| Coinbase | yes | no |
| OKX | yes | no |
| OKX Perps | yes | yes |
| Kraken | yes | no |
| Gate | yes | no |
| MEXC | yes | no |
| Hyperliquid Perps | yes, 20 price levels a side | no |
| Hyperliquid Spot | yes, 20 price levels a side | no |
| Yahoo Finance, China and Hong Kong, CSV datasets and the demo data | no | no |

Liquidations are what the [footprint's liquidation markers](#footprint-profile) draw.

Trade and order sizes are in the base coin, on OKX Perps too (the exchange counts contracts; Vost converts them).

Two exchanges are slower than the rest:

- **Gate** hands out its full order book from a copy up to about a minute old, so the book can take that long to appear, and to come back after an interruption. Trades stream straight away.
- **Hyperliquid** sends its 20-level book only every few seconds, sometimes every 20 seconds, so the book lags behind its trades.

## "No order flow for this market"

This message means Vost has no trade and order book feed for the market's provider. It is not a fault and trying again will not change it. The chart and its [live candles](charts.md) work as usual. To see order flow, chart the market on one of the providers above.

## After an interruption

If the connection to the exchange drops, or an order book update goes missing, Vost fetches the whole book afresh rather than carry on from a book with holes in it. That takes a few seconds. Trades made while the connection was down are not filled in.
