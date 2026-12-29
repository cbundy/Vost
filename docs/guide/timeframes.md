# Timeframes

## The picker

The top bar has a button for each favourite interval (1m and 1h to start with). The chart's own interval is highlighted, and gets a button of its own when it is not a favourite. The caret beside them opens the grid of intervals. On a phone the bar shows just the chart's interval and the caret.

![The interval grid](../evidence/interval-picker/interval-picker-grid-desktop.png)

Click an interval and the chart reloads on it. Each chart in a [layout](layouts.md) has its own interval, and the top bar acts on the active chart. `1Y` is twelve months. Escape or a click outside closes the grid.

### Favourites

Point at an interval in the grid and click its star to keep it on the top bar; click the star again to take it off. Up to 8 favourites are kept and saved on the server.

![A favourite added](../evidence/interval-picker/interval-picker-starred-desktop.png)

### Typing an interval

Pick **Custom** in the grid, or just start typing a number while the grid is open. Type the number, then the unit: `m` minutes, `h` hours, `d` days, `w` weeks or `M` (capital) months, for example `125m`, `2h`, `3d` or `3M`. The line under it says whether the provider serves it or what it is built from, or why it cannot be used. Press Enter or **Use** to set it. **‹ Sizes** goes back to the grid.

![Typing an interval](../evidence/interval-picker/interval-picker-type-minute-desktop.png)

### The list in the chart legend

Click the interval at the end of a chart's legend title to pick from a list with full names. It sets the interval of that chart. It lists the provider's intervals and your saved ones.

![The list from the legend](../evidence/interval-picker/interval-picker-list-desktop.png)

### Greyed-out entries

Point at a greyed-out entry to see why:

- **s** (seconds) and **T** (tick) bars need trade data Vost does not load yet.
- **R** (range) bars are not available yet.
- **Tape** is greyed out on a market without order flow. Elsewhere it opens the [Tape view](order-flow.md#tape).
- Any other interval is one the current provider can neither serve nor build.

## Built timeframes (marked `*`)

Some providers lack timeframes that others have. Vost offers them anyway, built on the server from a lower native timeframe, and marks them `*` in the grid and the list (hover to see what it is built from). Today that is Coinbase 30m, 4h, 1w and 1M, Kraken 1M and Yahoo 4h. A built timeframe has history and works with **Live**.

![A chart on a built timeframe](../evidence/built-timeframe/built-timeframe-chart-desktop.png)

## The Build setting

The **Build** switch in the **Chart data** pop-up (the database icon in the top bar) is off by default and remembered. With it on, every timeframe above the provider's lowest is built from the next lower native one instead of using the exchange's own bars, for history and for live. Built stock daily bars can differ slightly from the exchange's official ones, and OKX's own daily bars use UTC+8 days while built ones use UTC.

![The Build setting on](../evidence/built-timeframe/built-timeframe-setting-on-desktop.png)

## Custom intervals

An interval you [type](#typing-an-interval) that the provider does not list is saved. Saved intervals are on the **Saved** line of the grid and in their unit's group of the legend's list, and each can be removed there with **✕**.

Up to 20 are kept, saved on the server. One the provider cannot serve is greyed out on the **Saved** line and left out of the list. Removing one moves every chart on it to the provider's default timeframe. The Demo provider generates any interval.

![A saved interval](../evidence/custom-timeframe/custom-timeframe-added-desktop.png)

For how the server builds bars, see [Data sources](../DATA-SOURCES.md).
