# Pine Script

Vost runs Pine Script v5 and v6 with the PineTS runtime. Pine indicators draw on the chart, and `strategy()` scripts also backtest. What is and is not supported is in [Pine support](../PINE.md).

## The Pine pane

Press **Pine Editor** in the top bar (or **Edit** on a Pine indicator in the Indicators section) to open the Pine pane beside the chart. It has a code editor with highlighting, autocomplete and error markers, an indicator selector, the run status and errors, and the script's inputs. Drag its handle to resize; the close button hides it. On windows 900px wide and below it is a dialog that closes with Escape. A status line shows the cursor position and Pine version.

![The Pine pane](../evidence/pine-pane/pine-pane-editor-desktop.png)

### Add to chart

What you type is a draft: the chart, the inputs list and the messages stay as they were. Press **Add to chart** (or Ctrl+Enter, Cmd+Enter on a Mac) to put the edited script on the chart and run it. The button is enabled only while the draft differs from the script on the chart. An unapplied draft is kept with the indicator, so it survives closing the pane, switching indicators and reloading, and a saved layout keeps it. Errors always describe the last script you added, and update only when you add again. Backtests, the optimizer and Compare use the script on the chart, never an unapplied draft. Input controls apply at once, since they are not the editor. **Convert to v6** converts the draft and writes it back as a draft, so press Add to chart afterwards.

![A draft that is not on the chart yet, with Add to chart enabled](../evidence/pine-pane/pine-pane-unapplied-desktop.png)

### Inputs

Every input of the script gets a control that fits its type: a number field, a checkbox, a select (for `input.source`, which lists the eight price sources, and for inputs with options), a color picker with an opacity slider, a UTC date-time field for `input.time`, a timeframe select (Chart, then the chart's own intervals), text fields for symbols and sessions, and a multi-line field for `input.text_area`. A symbol field suggests symbols from the current provider but never changes the chart's symbol. Inputs sit in the script's own groups (the heading), side by side where it sets `inline`, and a script's `tooltip` shows on the label (hover the label or the i mark). The same controls are in the Backtest pane.

![The inputs of a script in the Pine pane](../evidence/pine-pane/pine-pane-inputs-desktop.png)

![The last inputs: timeframe, symbol, session, date-time and text](../evidence/pine-pane/pine-pane-inputs-more-desktop.png)

### Messages

After a successful run, a Messages section below the inputs lists what the script said on the loaded bars: the `alert()` calls that fired, the `alertcondition()`s that came true (with how many bars and the last one), and the `log.info`, `log.warning` and `log.error` lines, with times in the chart's time zone. Each list shows the newest 500 and says how many more are not shown. Pine alerts are only listed here; they are not sent to Vost's alerts, and a condition that was never true on the loaded bars is not listed. `runtime.error()` stops the run and shows its message as an error.

![Messages in the Pine pane](../evidence/pine-pane/pine-pane-messages-desktop.png)

Pine strategies run from the Backtest tab and the Optimizer too ([Backtesting](backtesting.md)).

## What a script sees of the chart

A script runs with the chart's symbol, timeframe and market details, the same on the chart, in the backtester and in the optimizer. `syminfo.ticker` is the symbol, `syminfo.tickerid` reads like `BINANCE:BTCUSDT`, `syminfo.type` is `crypto` (or `stock` for Yahoo), and `timeframe.period`, `timeframe.in_seconds()` and `timeframe.isintraday` match the chart, also on a custom timeframe such as `2h`. `math.round_to_mintick` works. A chart that shows an imported dataset uses the dataset's name, source and bar length instead.

A script can ask for the same symbol at another timeframe with `request.security`, for example the daily EMA on an hourly chart (`request.security(syminfo.tickerid, "D", ta.ema(close, 10))`), and gets the real daily, 12-hour or 15-minute values from the chart's data source (the Build setting applies). The value of a finished higher bar shows on the last chart bar inside it, and the day still in progress never shows its final close, so a backtest, an optimizer combination, a walk-forward window and replay see the same numbers and nothing from the future. `lookahead_on` without `[1]` does look ahead in a backtest, as in TradingView. Company financials, economic data, Pine Seeds, dividends, splits and earnings are not available: a script that asks for them (`request.financial`, `economic`, `seed`, `dividends`, `splits`, `earnings`) stops with a message naming the call. A seconds timeframe or a timeframe the data source cannot give stops the run with a message naming the symbol and timeframe. 
A script can also read another symbol, for example `request.security("BYBIT:ETHUSDT", "", close)` on a Binance chart. Without a prefix the symbol comes from the chart's own data source; a prefix names a Vost data source (`binance`, `coinbase`, `kraken`, `bybit`, `okx`, `mexc`, `gate`, `binance-perps`, `bybit-perps`, `okx-perps`, `hyperliquid-perps`, `hyperliquid-spot`, `yahoo`, in any case). The values are aligned to the chart the same way, so the chart, a backtest and an optimizer give the same numbers, and `syminfo.ticker` and `syminfo.prefix` inside that expression describe the other symbol. `request.security_lower_tf` works the same way, and `request.currency_rate("BTC", "USDT")` reads the pair from the chart's data source. A prefix Vost does not know, a symbol the data source does not have (unless the call passes `ignore_invalid_symbol = true`), or a currency pair it lacks stops the run with a message that names it. A chart of an imported file has no data source of its own, so there the symbol needs a prefix.

![Another symbol, Bybit ETHUSDT, plotted in its own pane under a Binance BTCUSDT chart](../evidence/pine-security/pine-security-other-symbol-desktop.png)

![A daily EMA plotted on an hourly chart steps once a day](../evidence/pine-security/pine-security-daily-ema-desktop.png)

An indicator can also declare its own timeframe, as in TradingView: `indicator("Daily SMA", overlay=true, timeframe="D", timeframe_gaps=false)` runs the whole script on daily bars and shows its values on the chart's bars. Each daily value shows on the last chart bar of its day (the day still in progress shows its value so far, never its final close; see [Repainting](#repainting)); with `timeframe_gaps=false` it holds until the next day's value, with the default `true` it shows only on that one bar. A script that names `timeframe` in its `indicator(...)` call (even `timeframe=""`) shows a Calculation section in the Pine pane, after its own inputs, as in TradingView: a Timeframe list (Chart, or any interval in the chart's list) and a "Wait for timeframe closes" checkbox (the script's `timeframe_gaps`). Changing either re-runs the indicator on that timeframe and the choice is saved with the chart; a script without the argument has no such section. A timeframe lower than the chart's runs the script on the lower bars and each chart bar shows the last value inside it. The lower bars loaded are the newest 20000 at most, so on a long chart the oldest chart bars show no value. A chart of an imported file cannot give lower bars, and a seconds timeframe or one the data source cannot give stops the script with a message naming both timeframes and where the timeframe came from (the script or the Calculation setting).

![A daily SMA from a declared timeframe steps once a day on an hourly chart](../evidence/pine-security/pine-security-declared-timeframe-desktop.png)

![The Calculation section set to the daily timeframe, not waiting for closes](../evidence/pine-security/pine-security-calculation-higher-desktop.png)

![The Calculation section set to 15m: each hourly bar shows the last 15m value inside it](../evidence/pine-security/pine-security-calculation-lower-desktop.png)

## Repainting

A script repaints when a value it showed on the live bar changes by the time the bar has closed. Most of what a script reads never does: built-ins, `ta.*` series, `var` state, crossovers and strategy trades give a closed bar the same value live as after a reload. `request.security` with the default `lookahead_off` does not repaint either: the live bar holds the last finished higher bar. What does repaint is an indicator that declares a higher timeframe (`indicator(timeframe="D")`): as in TradingView, its live bar follows the higher bar still forming, and the value is replaced when that bar closes.

**Settings**, **Charts** has a **Pine scripts** card ([Getting started](getting-started.md#charts)) with **Higher timeframes on the live bar**: **Follow the forming bar (as TradingView)** is the default, and **Only finished bars (no repaint)** makes such a script run only on finished higher bars, so its live values always match a reload. The choice is saved, applies at once to every Pine indicator on every open chart, and reaches backtests and the optimizer from their next run (a result already shown is not re-run).

Either choice leaves the repaints a script makes itself: `request.security` with `lookahead_on` and no `[1]`, negative offsets, and logic on `barstate.isrealtime`.

Two limits: the time zone is always UTC (right for crypto, not for Yahoo stocks), and the tick size is estimated from the prices on the chart, not taken from the exchange.

## Shapes in a script's own pane

A script that draws in its own pane (`overlay=false`) shows its `plotshape` and `plotchar` marks in that pane, not on the candles: `abovebar` and `top` at the top of the pane, `belowbar` and `bottom` at the bottom, `absolute` at the plotted value. Overlay scripts keep their marks on the candles. A `plotshape` shows its `text` beside the shape, and `size` (`tiny`, `small`, `normal`, `large`, `huge`) sets how big it is.

![Shapes in the script's own pane, none on the candles](../evidence/pine-render/pine-render-pane-desktop.png)

## Plot styles

Plots draw the options a script gives them, as TradingView does:

- `linewidth` sets the line width; with none the line is 1 pixel wide, as in Pine. It also sets the size of `circles` and `cross` points and the width of `hline`.
- `offset=n` moves a plot n bars right (negative: left); values moved past the first or last bar are dropped.
- `style=plot.style_stepline` (and `style_stepline_diamond`) draws steps, `style_area` and `style_areabr` a filled area down to `histbase` (default 0), `style_columns` and `style_histogram` columns that start at `histbase`, `style_circles` and `style_cross` points only.
- `hline` takes `linestyle=hline.style_solid`, `style_dashed` (the default) or `style_dotted`.
- `plotchar` draws its character in the plot's colour: any character works, emoji included, and a star when none is given. It sits above or below the bar on the candles (in the pane for a script with `overlay=false`), is sized by `size` and carries its `text`.

![A script pane with a thick offset step line, an area and columns based at 50, dots, dashed, dotted and solid hlines, shape text in two sizes and plotchar characters](../evidence/pine-render/pine-render-plot-styles-desktop.png)

![plotchar characters and text above and below the candles](../evidence/pine-render/pine-render-plot-chars-desktop.png)

## Fills

`fill()` shades the area between two plots, or between two `hline`s, in the pane of those lines: the RSI 30/70 band, or a moving-average cloud that changes colour with `color = a > b ? color.green : color.red`. The area takes the fill's own colour, transparency included, sits beneath the lines and leaves a gap where either side has no value. The gradient form of `fill` is not shown yet.

![A shaded cloud between two moving averages that turns green or red](../evidence/pine-render/pine-render-fill-cloud-desktop.png)

## Custom candles, bar colors and arrows

`plotcandle` and `plotbar` draw their own candles and bars, with the colors the script gives them (body, wick and border). A script with `overlay=false` shows them in its own pane, an overlay script on the chart. `plotarrow` draws an up arrow below the bar for a positive value and a down arrow above it for a negative one, larger for a larger value.

![Custom candles and arrows in the script's own pane](../evidence/pine-render/pine-render-candles-desktop.png)

`barcolor` recolors the chart's own candles (body, wick and border). When several scripts color the same bar the last one in the list wins. Hide or remove the script and the normal candles come back.

![Chart candles recolored by barcolor, with bars and arrows on the price pane](../evidence/pine-render/pine-render-bar-colors-desktop.png)

![The same chart with the script hidden: the normal candles are back](../evidence/pine-render/pine-render-bar-colors-off-desktop.png)

## Drawing objects

The `line`, `box`, `polyline`, `linefill`, `label` and `table` objects a script makes are drawn on the chart, in the state the script left them: a line moved with `line.set_xy2` is where it ended up, and a deleted object is gone. A script with `overlay=false` draws them in its own pane, on that pane's scale (a script that only draws still gets a pane); an object made with `force_overlay=true` goes on the candles. They follow the script: hiding it hides them, and during a replay they show only once the replay has reached the end of the run.

Lines keep their colour, width and style (solid, dashed, dotted, or an arrow at either or both ends) and can extend left, right or both to the edge of the pane, so a line that ends bars after the last candle reaches into the empty space on the right. Boxes draw their border, background and text, aligned and wrapped as the script says. Polylines can be closed, filled and curved. A `linefill` shades the area between its two lines, extensions included. `max_lines_count`, `max_boxes_count` and `max_polylines_count` keep the newest objects.

![Lines, boxes, polylines and a line fill drawn on the candles by a Pine script](../evidence/pine-drawings/pine-drawings-overlay-desktop.png)

`label` objects show at their bar and price in the style the script gave: the bubble styles (`label_up`, `label_down`, `label_left`, `label_right`, `label_center` and the four corner styles) with a pointer toward the bar, `style_none` and `style_text_outline` as text alone, and the shapes (`circle`, `square`, `diamond`, `cross`, `xcross`, triangles, arrows, `flag`) with the text beside them. Colours, text size, `\n` line breaks and text alignment are kept, and `yloc.abovebar` / `yloc.belowbar` put a label just above the bar's high or below its low. `max_labels_count` keeps the newest labels.

`table` objects are pinned to the place the script chose out of the nine (`position.top_left` to `position.bottom_right`) and stay there while you scroll or zoom the chart. Each cell shows its text, colours, size and alignment, merged cells span their range, and the table's background, border and frame are drawn. A column or row with no cell takes no space.

![Labels in several styles and a table drawn by a Pine script; hovering a label shows its tooltip](../evidence/pine-drawings/pine-drawings-labels-tooltip-desktop.png)

Hover a label or a table cell that has a tooltip and the text shows next to the pointer. Apart from that the objects are only a picture of the script's output: you cannot select, move, edit or save them, and a click on one goes through to the chart.

## Converting old scripts

A script with no `//@version` line, or a version below 5, will not run. The pane says so and shows **Convert to v6**. It rewrites the source in one edit (Ctrl+Z restores the original) and reports "Converted from Pine v<N> to v6". Whatever it cannot convert safely stays with a `// TODO(convert)` comment above it; search for that.

![Converting a legacy script](../evidence/pine-convert/pine-convert-legacy-desktop.png)

## Libraries

A script can `import user/name/version as x` a TradingView library. The server looks the library up (open-source ones only), keeps a copy and serves it to every tab. If it cannot be fetched, the run fails with a message naming it and a **Paste library** button. **Libraries** in the pane head lets you paste a library's source once (give the path as `user/name/version`) and remove stored ones.

![The Pine libraries dialog](../evidence/pine-libraries/pine-libraries-dialog-desktop.png)

## TradingView indicators

**TradingView indicators** in the pane head lets you add an open-source indicator from TradingView. Search by name, or paste a `https://www.tradingview.com/script/...` link, and press **Add**: the server fetches the script and keeps a copy with its author and licence (your browser never contacts TradingView). The list shows each one's author, the first line of its licence and when it was added; **Open in editor** puts it on the chart and in the Pine editor, and **Remove** drops the copy. A closed-source script, a strategy or a library is refused with the reason. TradingView's endpoints are unofficial, so they may change.

![Searching TradingView for Supertrend and adding it](../evidence/pine-indicators/pine-indicators-added-desktop.png)

![A closed-source script is refused with a clear reason](../evidence/pine-indicators/pine-indicators-closed-source-desktop.png)

## Compare

The page at `/compare` (also the **Compare** link in the Pine editor head) puts 2 to 4 scripts side by side, Code A to Code D. Paste or type into a pane, **Load** a Pine indicator from the chart, **Open file** (`.pine` or `.txt`) or **Clear** it. **Compare against** picks the reference pane; the others show only what differs: unchanged code folds into an "N unchanged lines" bar (click it to open that run), a small change inside a line is shown in the line (the removed text struck through in red next to the added text in green), and an added or changed line is green and a removed line red. A pane with no text reads **Empty** and shows no marks. It loads no market data and runs no Pine code.

![Four scripts compared](../evidence/compare/compare-four-desktop.png)
