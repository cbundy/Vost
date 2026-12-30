# Options

The **Options** panel shows what the Bitcoin and Ether options market on [Deribit](https://www.deribit.com) says about the coin on your chart: how far price may move and where it may stall or speed up. It needs no key. How each figure is worked out is written down in [Data sources, Deribit (options data)](../DATA-SOURCES.md#deribit-options-data).

## Open it

Click **Options** in the chart toolbar, beside **Indicators**, or pick **Options** in the **Panels** menu. It is a section of the [side panel](getting-started.md#the-side-panel), so it is a drawer on a narrow screen and a bottom sheet on a phone.

The panel follows the symbol of the active chart. It has figures for Bitcoin and Ether charts from any provider (`BTCUSDT`, `BTC-USD`, `XBTUSD`, `ETH-PERP` and so on). For any other symbol, stocks and other coins included, it says that options data is not available. While it is open the figures refresh every 30 seconds. If Deribit cannot be reached, the last figures stay on screen; if there are none yet, the panel says why and offers **Retry**.

![The Options panel on a BTC chart](../evidence/options/options-still-desktop.png)

## The figures

A figure that cannot be worked out shows as `-`. Money is in US dollars, with K, M and B for thousands, millions and billions. The small line under a figure says which expiries it covers.

- **Expected move**: how far the options market thinks price can move, up or down, by the next expiry, with the time left until then. It is the price of buying both a call and a put at the current price, shown in dollars and as a percentage.
- **Dealer regime**: **Long gamma** means the dealers who sell options tend to buy dips and sell rallies, so moves are calmer. **Short gamma** means they chase the price, so moves are bigger.
- **P/C ratio**: open puts divided by open calls. Below 1 there are more calls, above 1 more puts.
- **25Δ RR** (25 delta risk reversal): how much more expensive a far-out-of-the-money call is than the matching put, in points of implied volatility. A positive number means calls are richer, a negative one that puts are.
- **Top node**: the strike with the largest gamma exposure (GEX), marked with a star, and that exposure. Price often reacts around it.
- **Above / below spot**: the net gamma exposure of all strikes above the current price and of all strikes below it, and which side holds the larger amount.

## The tabs

**Levels** lists the studies that put options levels on the chart. **Show levels on chart** adds [GEX Profile and Expected Move](#studies-on-the-chart) to the active chart, whichever of the two it does not have yet; with both there the button reads **Levels on chart**. The **+** adds one more of a study to the chart for all twelve of them: [GEX Profile, Expected Move, GEX Curve, Strike Lanes, Greek Exposure, Options Heatmap, Exposure History, Options Dashboard, Options Odds Cloud, Spot Exposures, Strike Breakdown and Strike Matrix](#studies-on-the-chart). **Flow** shows [what has traded in the last 24 hours](#the-flow). **Volatility** lists [the studies of implied volatility](#volatility). **Chain** shows the [option chain](#the-chain).

![The Options panel as a bottom sheet on a phone](../evidence/options/options-levels-narrow.png)

## Volatility

The **Volatility** tab asks whether volatility is cheap or expensive: how big a move option prices allow for. It lists seven studies: **IV Term Structure**, **Risk Reversal Skew**, **Implied Volatility**, **DVOL**, **IV Smile**, **Volatility Surface** and **IV Rank**. The **+** of each adds [that study](#studies-on-the-chart) to the active chart.

**Show volatility on chart**, above the list, adds [Implied Volatility and IV Rank](#studies-on-the-chart) to the active chart, whichever of the two it does not have yet; with both there the button reads **Volatility on chart**. The line under it names the two studies.

![The Volatility tab](../evidence/options/options-volatility-desktop.png)

![Implied Volatility in its pane and IV Rank's gauge on a BTC chart](../evidence/options/options-volatility-shown-desktop.png)

## The chain

The **Chain** tab lists what calls and puts cost at each strike around the current price.

- The strip at the top holds every expiry with its days to expiry (DTE; a started day counts whole). The nearest is picked first; the arrows scroll to the rest.
- **Calls**, **Puts** or **Calls and puts** picks the sides shown.
- Each side shows **bid × ask**, quoted in the coin (0.0260 is 0.026 BTC); `-` means nobody is bidding or asking. The number and bar under it are the open interest, the bar measured against the largest of that side among the strikes shown.
- The strike sits in the middle with its distance from the current price. The row naming the price marks where the price is now. Shaded cells are in the money: calls below the price, puts above it.
- The settings button at the right picks how many strikes are shown around the price (4, 6, 10, 20 or all) and whether the bar shows open interest or the volume of the last 24 hours.

![The Chain tab on a BTC chart](../evidence/options/options-chain-desktop.png)

**Full chain** opens every strike of the expiry in a larger window, with each side's mark implied volatility (IV).

![The full chain](../evidence/options/options-chain-full-desktop.png)

**Flow Tape** lists the latest option trades, newest first: time in UTC, instrument, whether the taker bought or sold, size in contracts, the premium paid and the IV. Both windows refresh with the panel.

![The flow tape](../evidence/options/options-chain-flow-tape-desktop.png)

## The flow

The **Flow** tab shows what option traders did in the last 24 hours.

The bar at the top weighs bullish against bearish premium (the money paid for options). A trade is judged by the taker, the side that accepted a waiting price: a bought call or a sold put counts as bullish, a bought put or a sold call as bearish. The bar is drawn in your chart's up and down colors, with both amounts under it. With no trades it is an even grey bar. While your server is still collecting the day's trades, a note says that the 24 hour window is still filling.

![The Flow tab](../evidence/options/options-flow-still-desktop.png)

**Show flow on chart**, under the bar, adds [Flow by Strike and Net Flow](#studies-on-the-chart) to the active chart, whichever of the two it does not have yet; with both there the button reads **Flow on chart**.

**Top contracts** lists the five leading contracts, each with its strike, C (call) or P (put) and its expiry. Pick what they are ranked by:

- **Volume**: contracts traded.
- **Premium**: the money paid for them.
- **OI**: open interest, the contracts open now.
- **Unusual**: contracts that traded at least as many times as their open interest in the 24 hours, shown as that multiple (`2.4x`).
- **Sweeps**: the premium of sweeps. A sweep is two or more fills of one contract on the same side at the same moment: one order taking several waiting ones.

**Single leg** leaves out trades that were one leg of a multi-leg trade (a spread, for example), in every view but OI.

A value in your chart's down color means the contract's premium was bearish on balance over the 24 hours; with **Single leg** on, only single leg trades are weighed. OI values are never colored.

Press a row to open its expiry in the **Chain** tab. An expiry that has passed is no longer listed, so the chain then shows the nearest one.

![The Flow tab in the bottom sheet on a phone](../evidence/options/options-flow-sheet-narrow.png)

## Studies on the chart

GEX Profile, Expected Move, GEX Curve, Greek Exposure, Options Heatmap, Exposure History, Options Dashboard, Options Odds Cloud, Spot Exposures, Strike Breakdown, Strike Matrix, Strike Lanes, IV Term Structure, IV Smile, DVOL, Volatility Surface, IV Rank, Implied Volatility, Risk Reversal Skew, Flow by Strike and Net Flow are indicators: each has a row in the price legend (Exposure History, Implied Volatility, Risk Reversal Skew, Net Flow and DVOL in the legend of their own pane) with the eye, settings and remove buttons, is saved with the layout, and follows the [indicator settings](charts.md#indicator-settings). Add them from the Options panel: Flow by Strike and Net Flow with [Show flow on chart](#the-flow), IV Term Structure, DVOL, IV Smile, Volatility Surface, IV Rank, Implied Volatility and Risk Reversal Skew from [**Volatility**](#volatility) (Implied Volatility and IV Rank also with **Show volatility on chart**), the others from **Levels**. They follow the chart's symbol and refresh with the panel closed too: the Options Heatmap, Exposure History, Implied Volatility, Risk Reversal Skew and IV Rank every 5 minutes, DVOL every minute, the others every 30 seconds.

- **GEX Profile** draws one bar per strike at the strike's price, from the right edge of the chart leftwards. A longer bar is a larger net gamma exposure; its colour says whether it is positive or negative. The largest is the top node, marked with a star and its value.
- **Expected Move** draws two lines, the price now plus and minus the expected move, with a light fill between, from now until the expiry. The expiry usually lies to the right of the last bar: scroll the chart to the left to see more of the band.

- **GEX Curve** shows how the net gamma exposure of all strikes together would change if price moved. For each of many prices above and below the current one, every option's gamma is worked out as though the coin traded there, turned into dollars of exposure as in GEX Profile, and added up, calls plus and puts minus. The result is a curve against the price axis, from the right edge of the chart leftwards: the further left, the larger the exposure at that price, in one colour where it is positive (moves calmer) and another where it is negative (moves bigger). The price where it changes sign, nearest the current price, is the **gamma flip**, drawn as a line across the chart with its price. When the curve does not change sign, there is no line and the legend row says **No gamma flip near spot**. The curve covers at least 15% either side of the current price.
- **Greek Exposure** draws one bar per strike, from the right edge of the chart leftwards, showing how exposed the dealers are at that strike in the greek you pick under **Greek**: **Delta** (the start), **Gamma**, **Vanna** or **Charm**. A longer bar is a larger figure, its colour says whether it is positive or negative, and the largest is marked with a star and its value. Dealers are taken as long calls and short puts, so a call counts as it is (+1) and a put reversed (-1). Each strike is the sum over its options of:
  - **Delta**: ±1 × delta × open interest × contract size × price. The dollars of the coin the dealers' options act like. Calls (positive delta) and puts held short (negative delta, reversed) both come out positive, so these bars are never negative: a positive bar is exposure that gains when price rises.
  - **Gamma**: ±1 × gamma × open interest × contract size × price² × 0.01. Dollars of delta per 1% price move, the same figures as GEX Profile. Positive: the dealers tend to sell rises and buy dips, which calms price. Negative: they chase the move.
  - **Vanna**: ±1 × vanna × open interest × contract size × price × 0.01. Dollars of delta per 1 point of implied volatility. Positive: the dealers' delta grows when volatility rises and shrinks when it falls. Negative: the reverse.
  - **Charm**: ±1 × (-charm ÷ 365) × open interest × contract size × price. Dollars of delta change as one day passes, with price and volatility unchanged. Positive: the dealers' delta grows with time. Negative: it shrinks.

  Price is Deribit's index price. Delta and gamma come from each option's mark implied volatility; vanna is the change of delta per unit of volatility and charm its change per year of time left, both worked out from the same figure and the expiry's forward price. An option that lacks what a greek needs, or has expired, is left out.

**Options Heatmap** shows how the gamma exposure of each strike has changed over time, behind the candles. Each strike is a band at its price, coloured by the sign of its net GEX (all expiries together); the stronger the colour, the larger the exposure next to the largest one on screen. A column starts at the time the figures were recorded and holds until the next one. There is no history to download: your Vost server records it itself, every 5 minutes, so the heatmap starts when the server first recorded and has nothing for the candles before that. See [options history](../DEPLOYMENT.md#options-history). Under **Style**, set the colour and opacity of **Positive** and **Negative** or turn either off. While nothing is recorded yet, the legend row says **No options history yet**.

![Options Heatmap behind the candles of a BTC chart](../evidence/options/options-heatmap-desktop.png)

**Exposure History** draws how the gamma exposure of all strikes together has changed over time, as three lines in a pane of its own under the chart: **Total**, **Above spot** (the strikes above the price at the time) and **Below spot** (the others). The values are dollars, and the dashed line marks zero. It uses the same [options history](../DEPLOYMENT.md#options-history) as the heatmap, recorded by your own Vost server, so it has nothing for the candles before the server first recorded. Where nothing was recorded for more than two steps (the bar length, at least 5 minutes), the lines break. Move the crosshair to read the three values of a bar. Under **Style**, set the colour, width, line style and type of each line. While nothing is recorded yet, the pane's legend says **No options history yet**; it also says **No options data for this symbol** or **Options data unavailable** when that is so.

![Exposure History in its pane under a BTC chart](../evidence/options/options-exposure-history-desktop.png)

![Exposure History on a narrow screen](../evidence/options/options-exposure-history-narrow.png)

**Implied Volatility** and **Risk Reversal Skew** each draw one line in a pane of its own under the chart, showing how the options market's view has changed over time:

- **Implied Volatility** (**ATM IV**) is how big a yearly move option prices allow for, in percent: the implied volatility at the money (at the current price), at 30 days to expiry.
- **Risk Reversal Skew** (**25Δ RR**) is which side costs more: the implied volatility of the 25 delta call less that of the 25 delta put, at 30 days to expiry, in volatility points. Below the dashed zero line puts (bets on a fall) cost more, above it calls do.

[Data sources](../DATA-SOURCES.md#deribit-options-data) says how the 30 day figures are worked out. Both use the same [options history](../DEPLOYMENT.md#options-history) as the heatmap, recorded by your own Vost server every 5 minutes, so they start when your server first recorded them: after an upgrade, the history recorded before has the gamma exposure but not these figures. Where a figure is missing for more than two steps (the bar length, at least 5 minutes), the line breaks. Move the crosshair to read the value of a bar. Under **Style**, set the colour, width, line style and type of the line, and for Risk Reversal Skew the colour, width and line style of its **Zero line**. While nothing is recorded yet, the pane's legend says **No options history yet**; it also says **No options data for this symbol** or **Options data unavailable** when that is so.

![Implied Volatility and Risk Reversal Skew in their panes under a daily BTC chart](../evidence/options/options-volatility-history-desktop.png)

![Both studies on a narrow screen](../evidence/options/options-volatility-history-narrow.png)

**Flow by Strike** shows where the last 24 hours of option trades leaned. At each strike it takes the bullish premium minus the bearish premium ([as the Flow tab judges them](#the-flow)) over every contract of that strike, calls and puts of all expiries, and draws one bar at the strike's price: longer for a larger amount, in the chart's up color when bullish has it and the down color when bearish does. A strike where the two are equal has no bar. The largest bar is labelled with its amount. Under **Style**, set the colour and opacity of **Bullish** and **Bearish** or turn either off.

The bars grow from the right edge of the chart, or from the left: pick **Move to left** or **Move to right** in the menu of its legend row (**Side** in its settings does the same). The first time a chart shows Flow by Strike, a hint points this out; **Got it**, Escape or a click elsewhere closes it for good.

![The hint a chart shows the first time it draws Flow by Strike](../evidence/options/options-flow-hint-desktop.png)

![Move to in the menu of the Flow by Strike legend row](../evidence/options/options-flow-move-menu-desktop.png)

![Flow by Strike on the left edge of the chart](../evidence/options/options-flow-left-desktop.png)

**Net Flow** draws, in a pane of its own under the chart, how the balance built up: at each bar, the bullish minus bearish premium of all trades from the start of the 24 hour window up to the end of that bar. Above the dashed zero line bullish premium leads, below it bearish. Bars from before the window have no value, and the line moves on as new trades arrive. Under **Style**, set the line's colour, width, style and type.

![Flow by Strike and Net Flow on a BTC chart](../evidence/options/options-flow-studies-desktop.png)

While no trades have arrived, the legend rows of both say **Options flow: awaiting Deribit trade data**.

![The two flow studies before any trade data](../evidence/options/options-flow-awaiting-desktop.png)

**Options Dashboard** sums up the symbol's options now in a table of nine tiles, pinned to a corner of the chart. Each tile has a name, a value and a short note, and reads `-` when the figure cannot be worked out. The first six are [the figures](#the-figures) at the top of the panel, with the same values:

| Tile | Value | Note |
| --- | --- | --- |
| **Expected move** | The price of the call plus the put at the current price, for the next expiry: in dollars and in percent. | The expiry's date and the time left. |
| **Dealer regime** | **Long gamma** when the total gamma exposure is above zero, else **Short gamma**. | Calmer or bigger moves. |
| **P/C ratio** | Open puts divided by open calls, all expiries. | More calls or more puts. |
| **25Δ RR** | The implied volatility of the 25 delta call less that of the 25 delta put, in points. | Which side is richer. |
| **Top node** | The strike with the largest net gamma exposure, all expiries. | That exposure. |
| **Above / below spot** | The net gamma exposure of the strikes above the current price and of those below it. | Which side is larger. |
| **Total GEX** | The net gamma exposure of every strike and expiry: gamma × open interest × contract size × price² × 0.01, calls plus and puts minus. | **calmer moves** above zero, else **bigger moves**. |
| **Gamma flip** | The price nearest the current one where that total, worked out as though the coin traded there, changes sign: the flip of GEX Curve on all expiries. | **none near spot** when it does not change sign. |
| **Max pain** | The listed strike at which all option holders together would be paid the least, were every unexpired option to expire there: open interest × contract size × the amount in the money, summed. | All expiries. |

**Position** picks the corner: **Bottom left** (the start), **Bottom right**, **Top left** or **Top right**. A top right table stands below the chart's buttons, and a bottom left one above the chart library's logo. On a narrow chart the text shrinks to fit. The table takes the colours of your color mode; under **Style**, set the colour and opacity of **Background** and **Text** or turn either off.

![Options Dashboard on a BTC chart, beside the panel](../evidence/options/options-dashboard-desktop.png)

![Options Dashboard on a narrow screen](../evidence/options/options-dashboard-narrow.png)

**Options Odds Cloud** draws where the options market thinks price will end, as three shaded bands nested in one another. At each expiry (the day an option ends), the inner band holds price with a 50% chance, the middle one with 68% and the outer one with 95%; the three figures are yours to change (**Inner band %**, **Middle band %** and **Outer band %**, from 1 to 99). Each edge starts at the current price and widens like a cone, through its price at each expiry. Between two expiries the edges are only joined up, evenly in the square root of time: the figures are those of the expiry dates. The expiries usually lie to the right of the last bar, so scroll the chart to the left to see more of the cloud. The odds are the ones implied by option prices, which carry a price for risk: they are not a forecast.

For each expiry:

1. Each strike gives one mark implied volatility (IV): that of the put below the expiry's forward price, of the call at or above it, or of the other one when that has none. Between strikes the IV follows a smooth curve that never overshoots them (a monotone cubic in ln(strike / forward)); beyond the outermost strikes it stays flat.
2. Every strike K on a fine grid gets the price of a call from that curve (Black-76, undiscounted): C(K) = F N(d1) - K N(d2), with d1 = (ln(F / K) + IV² T / 2) / (IV √T), d2 = d1 - IV √T, F the forward and T the years left.
3. The chance of price ending below K is 1 + dC/dK (the Breeden-Litzenberger formula), kept between 0 and 1 and never falling.
4. The band of chance p runs from the price with a chance of (1 - p) / 2 below it to the price with a chance of (1 + p) / 2 below it.

An expiry with fewer than 5 strikes that have an IV says too little about the shape of the curve, so it is drawn as a lognormal at its at-the-money IV (the same steps, with one IV at every strike), and the legend row says which: **Lognormal (few strikes): Dec 31**. An expiry without any IV is left out; with none at all, the row says **No implied volatility to draw**. Under **Style**, set the colour and opacity of **Cloud** or turn it off.

![Options Odds Cloud on a daily BTC chart](../evidence/options/options-odds-cloud-desktop.png)

![Options Odds Cloud on a narrow screen](../evidence/options/options-odds-cloud-narrow.png)

**Spot Exposures** draws a heat map behind the candles: for each bar on screen and each price row, how large the dealers' gamma exposure would be at that price at that bar's time. Every counted option's gamma is worked out as though the coin traded at the row's price, with the time left to expiry measured from the bar's time, turned into dollars as gamma × open interest × contract size × price² × 0.01, and added up, calls plus and puts minus: the figure [GEX Curve](#studies-on-the-chart) draws, bar by bar. The last bar's column is GEX Curve's figure for the figures on hand.

**Every bar uses today's open positions and implied volatility, not those held at the bar's time.** Only the time to expiry is replayed. The left of the chart therefore shows today's book played over past bars, not what the dealers' exposure really was then.

A cell is green where the exposure is positive (the dealers are long gamma there and tend to sell rises and buy dips) and red where it is negative (they chase the move). The stronger the colour, the larger the exposure next to the largest cell on screen, on one scale for both signs. In each column the row holding the bar's close is outlined. The price rows are round steps, about 60 to the height of the chart. With more than 150 bars on screen, one column stands for a block of neighbouring bars, and shows the time and close of the block's last bar. It starts on all expiries; **Expiry** can pick the nearest alone. Under **Style**, set the colour and opacity of **Positive**, **Negative** and **Spot** or turn each off. With nothing to draw, the legend row says **No gamma exposure to draw**.

![Spot Exposures behind the candles of an hourly BTC chart](../evidence/options/options-spot-exposures-desktop.png)

![Spot Exposures on a narrow screen](../evidence/options/options-spot-exposures-narrow.png)

**Strike Matrix** draws a board at the right of the chart: one row at each strike's price and one column for each expiry, the nearest first, named above it. **Expiries** sets how many columns there are, 4 at the start and up to 8; where the chart is too narrow for them, the far ones are left off so the board takes no more than half of it. Each cell is that strike's and expiry's dealer gamma exposure: gamma × open interest × contract size × price² × 0.01, calls plus and puts minus, the dollars of delta the dealers must trade per 1% price move. Price is Deribit's index price, and an option without a mark implied volatility, or one that has expired, is left out. Its colour says whether it is positive (the dealers tend to sell rises and buy dips) or negative (they chase the move). The stronger the colour, the larger the exposure next to the largest cell on screen, on one scale for both signs. That largest cell is marked beside the board with a star and its value. With nothing to draw, the legend row says **No gamma exposure to draw**. Under **Style**, set the colour and opacity of **Positive** and **Negative** or turn either off.

![Strike Matrix on a daily BTC chart](../evidence/options/options-strike-matrix-desktop.png)

![Strike Matrix zoomed out in price](../evidence/options/options-strike-matrix-zoomed-out-desktop.png)

![Strike Matrix on a narrow screen](../evidence/options/options-strike-matrix-narrow.png)

**Strike Lanes** draws a lane at the price of each strike whose options have traded, bar by bar: the thicker the lane on a bar, the more contracts traded at that strike within it, combo legs and block trades included, over all expiries. Calls grow up from the strike's line and puts down from it. Every bar and strike is measured on one scale, the largest of them the thickest, so a lane keeps its thickness as you scroll; where strikes lie close together all lanes are drawn thinner, so they stay apart. It draws from the same trades as [the flow](#the-flow), the last 24 hours: older bars are empty, and the legend row says since when (**Lanes from** and the time, in the chart's time zone). Until trades arrive it reads **Options flow: awaiting Deribit trade data**. [**Merge calls and puts**](charts.md#strike-lanes-merge) draws one band per bar for both together.

![Strike Lanes on an hourly BTC chart](../evidence/options/options-strike-lanes-desktop.png)

![Strike Lanes with calls and puts merged](../evidence/options/options-strike-lanes-merged-desktop.png)

![Strike Lanes on a narrow screen](../evidence/options/options-strike-lanes-narrow.png)

Under **Source**, **Expiry** picks **Nearest expiry** or **All expiries**. GEX Profile, GEX Curve, Greek Exposure, Options Odds Cloud and Spot Exposures start on all expiries. Options Odds Cloud on the nearest expiry draws its bands to that expiry alone. Expected Move starts on the nearest; on all expiries it draws one step per expiry, a widening cone. Under **Style**, set the colour and opacity of each part or turn it off: **Positive**, **Negative** and **Top node** for the profile, **Band** for the expected move, **Positive**, **Negative** and **Flip** for the curve, **Positive**, **Negative** and **Top node** for Greek Exposure, **Cloud** for Options Odds Cloud, **Positive** and **Negative** for Strike Matrix, **Positive**, **Negative** and **Spot** for Spot Exposures, **Low** and **High** for Volatility Surface, **Calls**, **Puts** and **Total** (used when merged) for Strike Lanes.

![GEX Profile and Expected Move on a BTC chart](../evidence/options/options-studies-desktop.png)

![GEX Curve and the gamma flip on a BTC chart](../evidence/options/options-studies-gex-curve-desktop.png)

![Greek Exposure showing gamma on a BTC chart](../evidence/options/options-studies-greek-gamma-desktop.png)

![Expected Move on all expiries, one step per expiry](../evidence/options/options-studies-cone-desktop.png)

On a symbol without options the studies draw nothing and their legend rows say **No options data for this symbol**. If Deribit cannot be reached before any figures arrived, they say **Options data unavailable**; the studies of the recorded history (Options Heatmap, Exposure History, Implied Volatility and Risk Reversal Skew) say the same when your server cannot give them the history.

![The legend rows on a symbol without options](../evidence/options/options-studies-unavailable-desktop.png)

**Strike Breakdown** shows, for one expiry (the day an option ends), how many options are still open at each strike. At each strike's price two short bars grow from the right edge of the chart: the upper one for the calls, the lower one for the puts, both as long as their open interest next to the largest single one of either side. A strike with none on a side has no bar there. The largest call bar and the largest put bar are labelled with their open interest in coins (**C 1.2K**, **P 900**). Start with it before an expiry, to spot the strikes that matter.

- The open interest of a strike's calls is the sum over its call options of open interest × contract size; the puts are the same.
- **Max pain** is the listed strike at which all holders of that expiry's options together would be paid the least, were it to end there: the sum over its options of open interest × contract size × the amount in the money (a call: price less strike; a put: strike less price; never below zero). When two strikes tie, the lower one is taken, as in the Options Dashboard, whose Max pain tile covers all expiries together.

A line across the chart marks max pain, with its price, the expiry's date and the time left. **Expiry** picks [which expiry](charts.md#strike-breakdown-expiry). When that one does not exist, the legend row says **Only 3 expiries ahead** (with the number there are); when it has no open options, **No open interest for Dec 31** (with its date). Under **Style**, set the colour and opacity of **Calls**, **Puts** and **Max pain** or turn each off.

![Strike Breakdown on a daily BTC chart](../evidence/options/options-strike-breakdown-desktop.png)

![Strike Breakdown on a narrow screen](../evidence/options/options-strike-breakdown-narrow.png)

**IV Term Structure** shows how much movement option prices allow for at each expiry, in a small chart in a corner of the price chart. It has one point per expiry still to come, placed by the days left until it, with the expiry dates along the bottom (dates that would run into each other are left out).

- **ATM IV**, the upper line: the implied volatility at the money. It is read at the expiry's forward price (the price the options market expects for that day), in a straight line between the implied volatility of the strikes just below and just above it, taking the put below the forward and the call at or above it. The two figures at the left are the lowest and the highest shown.
- **Risk reversal**, the lower bars: the implied volatility of the 25 delta call less that of the 25 delta put, in points. A bar above the zero line means calls are richer (more is paid for a rise), below it puts are. The figure at the left is the largest bar, up or down.

An expiry without two strikes around its forward has no point, and one without the strikes for a risk reversal has no bar. With no point at all the legend row says **No implied volatility to draw**. **Position** picks the corner: **Top right** (the start), **Top left**, **Bottom left** or **Bottom right**, clear of the chart's buttons and the chart library's logo. Under **Style**, set the colour and opacity of **ATM IV**, **Risk reversal** and **Background** or turn any off.

![IV Term Structure on the daily BTC chart](../evidence/options/options-iv-term-structure-desktop.png)

**IV Smile** draws one expiry's implied volatility strike by strike, as a curve against the price axis: each strike at its price, and the further left of the chart's right edge, the higher its implied volatility. Each strike takes the put below the expiry's forward price and the call at or above it. The lowest and the highest volatility in view are written beside their points. A short dashed line marks the forward, with its price, the at-the-money volatility (worked out as in IV Term Structure) and the expiry's date. **Expiry** picks which expiry, counted from the nearest; when there are fewer, the legend row says **Only 3 expiries ahead** (or however many there are), and with fewer than two strikes to join, **No implied volatility to draw**. Under **Style**, set the colour and opacity of **Smile** and **Forward** or turn either off.

![IV Smile on the daily BTC chart](../evidence/options/options-iv-smile-desktop.png)

**DVOL** draws Deribit's volatility index for the coin as a line in its own pane under the chart, over all the candles the chart has loaded. DVOL says how much movement option prices allow for over the next 30 days, as a yearly percentage: 55 means about 55% a year. Move the crosshair to read the value of a bar. Deribit gives the index every second, minute, hour, 12 hours or day; the line uses the longest of those that is not longer than a bar, and when the chart reaches back too far for that (more than 10,000 values), the next longer one that covers it, so neighbouring bars can then share a value. A bar the index has nothing for is left out. The line refreshes every minute. Under **Style**, set its colour, width, style and type. The pane's legend says **No options data for this symbol** or **Options data unavailable** when that is so.

![DVOL in its pane under a BTC chart, with IV Rank in the corner](../evidence/options/options-dvol-iv-rank-desktop.png)

**IV Rank** answers whether options are cheap or expensive next to the past year. A small box in a corner of the chart holds a ring filled to the rank, the rank in percent inside it, and beside it **1Y low** and **1Y high**, the lowest and highest daily DVOL of the last 365 days. The rank is (DVOL now - low) / (high - low): 0% means DVOL is at its lowest of the year, 100% at its highest. **Position** picks the corner. Under **Style**, set the colour and opacity of **Gauge** and **Background** or turn either off. When the year's values are all the same or there are none, the legend row says **Not enough DVOL history**.

![DVOL and IV Rank on a narrow screen](../evidence/options/options-dvol-iv-rank-narrow.png)

**Volatility Surface** shows what options cost at each strike and expiry, as a grid at the right of the chart: one row at each strike's price and one column for each expiry still to come, the nearest first, named above it. **Expiries** sets how many columns there are, 4 at the start and up to 8; where the chart is too narrow for them, the far ones are left off so the grid takes no more than half of it.

- Each cell is that strike's and expiry's implied volatility (IV): the movement the option's price allows for, per year. It is the mark IV of the put below the expiry's forward price (the price the options market expects for that day) and of the call at or above it, or of the other one when that has none. This is the out-of-the-money IV.
- The colour runs on one scale from the lowest to the highest IV among the cells on screen, from the **Low** colour and opacity to the **High** ones, so scrolling or zooming can change a cell's colour. When all cells are equal, they take the middle.
- A strike with no IV for an expiry leaves that cell empty.

Point the crosshair at a cell to read its expiry, strike and IV beside the grid, for example **Jan 9 · 110,000 · 55.0%**. With no IV at all, the legend row says **No implied volatility to draw**. Under **Style**, set the colour and opacity of **Low** and **High**. They are the two ends of one scale, so turning either off hides the whole grid. Volatility Surface and Strike Matrix both stand at the right of the chart: with both on, hide one with its eye.

![Volatility Surface on a daily BTC chart](../evidence/options/options-volatility-surface-desktop.png)

![The readout of the cell under the crosshair](../evidence/options/options-volatility-surface-crosshair-desktop.png)

![The Low and High rows of the Volatility Surface settings](../evidence/options/options-volatility-surface-style-desktop.png)

![Volatility Surface on a narrow screen](../evidence/options/options-volatility-surface-narrow.png)
