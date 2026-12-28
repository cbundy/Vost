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

**Levels** lists the studies that put options levels on the chart, such as the GEX profile and the expected move. **Show levels on chart** and the **+** buttons cannot be used yet. **Flow**, **Volatility** and **Chain** are coming.

![The Options panel as a bottom sheet on a phone](../evidence/options/options-levels-narrow.png)
