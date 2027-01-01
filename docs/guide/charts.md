# Charts

![A chart with volume and the legend](../evidence/chart/chart-desktop.png)

## The chart

A candlestick chart with a volume pane, drawn with TradingView's open-source lightweight-charts. Drag to pan and use the wheel or pinch to zoom. Right-click the chart for its menu, which has "Add alert at" the price you clicked: it opens the Alerts panel with that level filled in ([Alerts](alerts.md)).

Adding `/webgl` to Vost's address opens a test page: the same app, with its chart drawn by Vost's own WebGL chart engine. Nothing is saved differently there, and your layouts, drawings and settings are the same ones. The main page still draws with lightweight-charts. `/webgl` needs a browser with WebGL, and is slower than the main page on a machine without a graphics card.

Adding `/webgl2` instead opens the same app with its chart drawn by [Vela](https://github.com/LuxAlgo/Vela), an open-source chart library by LuxAlgo (Apache-2.0), whose mark sits on the chart. It is a test page too. On it a chart snapshot leaves out the price bars and your drawings, the price bars have no last price label or line, and a chart with many drawings responds more slowly than on the main page.

![The chart on /webgl2, drawn by Vela](../evidence/engine-pages/engine-pages-webgl2-desktop.png)

Adding `/webgl3` opens it with the chart drawn by [FerroChart](https://ferrochart.com), an open-source chart library (MIT or Apache-2.0), whose logo sits on the chart. It is a test page too, and needs a browser with WebGPU or WebGL2. On it a chart snapshot leaves out the price bars and your drawings, the price bars have no last price label or line, and a chart with many indicators and drawings responds much more slowly than on the main page, most of all when you switch symbol or timeframe.

![The chart on /webgl3, drawn by FerroChart](../evidence/engine-pages/engine-pages-webgl3-desktop.png)

Adding `/webgl4` opens it with the chart drawn by [alphacharts](https://github.com/alphabench/alphacharts), an open-source chart library by Alphabench (MIT), whose mark sits on the chart. It is a test page too, and needs a browser with WebGL or a 2D canvas. On it a chart snapshot leaves out the price bars and your drawings, the price bars have no last price label or line, and a chart with many indicators and drawings responds more slowly than on the main page, most of all when you switch symbol or timeframe.

![The chart on /webgl4, drawn by alphacharts](../evidence/engine-pages/engine-pages-webgl4-desktop.png)

Adding `/webgl5` opens it with the chart drawn by [TradeCanvas](https://github.com/bonguynvan/tradecanvas), an open-source chart library (MIT). It is a test page too, and needs a browser with a 2D canvas. On it a chart snapshot leaves out the price bars and your drawings, and the price bars have no last price label or line. Lower panes have no grid lines, the crosshair's upright line stays in the pane under the pointer, last value labels of lines at close prices can overlap, and an indicator or compared symbol shows no point at a time the charted symbol has no bar. A chart with many indicators and drawings responds more slowly than on the main page, most of all when you drag, pan or zoom.

![The chart on /webgl5 with a trend line and trade markers over TradeCanvas's candles](../evidence/engine-pages/engine-pages-webgl5-desktop.png)

Adding `/webgl6` opens it with the chart drawn by [TapeDelta](https://tapedelta.io) (commercial, used in its free tier), whose mark sits on the chart. It is a test page too, and needs a browser with WebGL2. Your drawings, trade markers and price lines (alerts among them) show over its price bars and never over the mark. You can pick a replay start by clicking the chart, switch the price scale to log, percent, indexed to 100 or back to auto fit, and the crosshair follows crosshair sync in a layout. Of the indicators only volume is drawn, and there are no lower panes. Panning and zooming stay on where the app turns them off, and a chart snapshot leaves out your drawings.

![The chart on /webgl6 with a trend line and trade markers over TapeDelta's candles](../evidence/engine-pages/engine-pages-webgl6-desktop.png)

## Chart types

The button beside the timeframe in the toolbar shows the chart type in use and opens the menu of them (on a phone it is in the **More** menu). Each chart of a layout keeps its own type, saved with the layout.

![The chart type menu](../evidence/chart-types/chart-types-menu-desktop.png)

| Type | What it draws |
| --- | --- |
| **Candle** | A candle per bar, coloured by whether it closed above its open. |
| **Hollow Candle** | A hollow body when the bar closed at or above its open, filled otherwise; coloured by the close against the previous close. |
| **Heikin Ashi** | Averaged candles that smooth out noise. The legend shows the Heikin Ashi values; the price label stays at the real close. |
| **Bars** | A line from low to high with the open on its left and the close on its right. |
| **Volume Bars** | Candles whose width follows the bar's volume, against the largest volume on screen. |
| **Columns** | A column from the bottom of the chart up to the close, coloured by the close against the previous close. |
| **High-Low** | A bar from the low to the high. |
| **Line**, **Line with Markers**, **Step Line** | The closes as a line, with a dot on each, or as steps. |
| **HLC Area** | The high, low and close as lines, with the space above the close in the up colour and below it in the down colour. |
| **Area** | The close line, filled down to the bottom of the chart. |
| **Baseline** | The close line, in the up colour above the middle of the prices on screen and in the down colour below it. |
| **Time Price Opportunity** | A market profile per day: letters showing when each price traded. See [Time Price Opportunity](#time-price-opportunity). |

Changing the type redraws the same bars: drawings, indicators, backtest trades, alerts and the price scale stay as they are. A Pine script's `barcolor` colours the candle and bar types, not the lines and areas. **Volume Footprint** shows each candle's buy and sell volume by price, on a market with [order flow](order-flow.md#volume-footprint). **Hide bars** is listed but not available yet.

![Hollow candles](../evidence/chart-types/chart-types-hollow-candle-desktop.png)

![Heikin Ashi candles with their values in the legend](../evidence/chart-types/chart-types-heikin-ashi-desktop.png)

![Volume Bars](../evidence/chart-types/chart-types-volume-bars-desktop.png)

![HLC Area](../evidence/chart-types/chart-types-hlc-area-desktop.png)

![Baseline](../evidence/chart-types/chart-types-baseline-desktop.png)

## Time Price Opportunity

Pick **Time Price Opportunity** in the chart type menu to see each session as a market profile instead of bars, on any market. By default a session is a day, cut into 30-minute blocks, lettered A to Z and then a to z. Each row is a price range, and it gets the letter of every block that traded there, so a long row is a price the market spent much time at. The choice is kept with the chart, like any chart type.

![Daily profiles with their point of control and value area](../evidence/tpo/tpo-profiles-desktop.png)

How to read a profile:

- **POC** (point of control), the light row: the price range with the most letters.
- **Value area**, the coloured rows from **VAL** to **VAH**: the rows around the POC holding 70% of the day's letters (the [Profile tab](#tpo-profile) changes that). With the default colors, orange blocks are earlier in the day, gold ones later. Rows outside the value area are grey.
- The three dashed lines carry their prices at the left of the profile. They are left out when the days are too close together to read them.

Zoom in (drag the time scale) to read the letters; zoomed out, the cells are plain blocks. By default the row size follows the price scale.

![Zoomed in, every cell shows its letter](../evidence/tpo/tpo-letters-desktop.png)

By default a day is a UTC day on a market that trades around the clock, and the exchange's own trading day on a stock exchange. On a chart whose interval divides the block size, the profiles are built from the chart's own bars and follow them live. On another interval Vost loads bars of the block size (or of the longest interval that divides it, such as 5-minute bars for 10-minute blocks), and they appear as they end. Where nothing finer exists (an imported file with longer bars), each of the chart's bars is one block, and the legend says so.

### TPO settings

Press the gear on the **Time Price Opportunity** row of the legend. Every edit shows on the chart at once. The settings are kept with the chart and in saved layouts. The **General**, [**Color**](#tpo-colors), [**Profile**](#tpo-profile), [**Volume**](#tpo-volume), [**Style**](#tpo-style) and [**Visibility**](#tpo-visibility) tabs are available.

![The General tab of the TPO settings](../evidence/tpo/tpo-settings-general-desktop.png)

#### TPO sessions

- **Session type**: Daily, Weekly (from Monday) or Monthly (by calendar month). Weeks and months begin at midnight UTC on a market that never closes, and in the exchange's time zone on a stock exchange.
- **Profile length**: cuts each session into profiles of this many blocks, counted from its open. 0 keeps one profile per session.
- **Custom sessions**: takes only the trading hours as the session and leaves out what trades outside them. It has no effect on bars of a day or longer.
- **Day / evening sessions (RTH / ETH)**: with daily custom sessions, the time outside the trading hours gets a profile of its own instead of being left out.
- **Trading hour**: the hours custom sessions use. **Chart session** is the exchange's regular hours, or the whole UTC day on a market that never closes. **Custom** uses your start and end.
- **Start time**, **End time** and **Timezone** (UTC, the exchange's or your browser's) apply to Custom trading hours, when Custom sessions is on. An end equal to the start is a full day; an end before the start runs past midnight. With weekly or monthly sessions, weeks and months then begin at midnight in this zone.

![Custom sessions from 09:30 to 16:00](../evidence/tpo/tpo-custom-sessions-desktop.png)

#### TPO calculation

- **Block size**: the time one letter stands for: 5, 10, 15 or 30 minutes, or 1 hour.
- **Row size**: **Auto** follows the price scale and shows its present value in ticks. A fixed size from 1 to 1000 ticks stays put; one so fine that a profile would need more than 1,000 rows is widened.
- **Rolling composite sessions**: merges this many profiles in a row into one, counted back from the newest, so the latest one is always full. Each block keeps the letter of its own session. 0 is off.

![One-hour blocks](../evidence/tpo/tpo-block-1h-desktop.png)

#### TPO colors

The **Color** tab.

![The Color tab of the TPO settings](../evidence/tpo/tpo-settings-color-desktop.png)

- **Color scheme**: four colours, picked from the swatches.
- **Custom colors**: uses four colours of your own instead. They start as the chosen scheme's; press a swatch under **Colors** to change one.
- **Block display**: **Blocks + Letters**, **Letters** (no fill, each letter in its block's colour) or **Blocks** (no letters). Cells too small to hold a letter are drawn as blocks whatever is chosen.
- **Font** and **Font weight**: how the letters are written.
- **Color mode**: **Period** divides the session's blocks evenly over the four colours, first to last. **Gradient** colours a row by its distance from the POC, the first colour beside it and the last at the top and bottom of the profile. The POC row stays light in both.
- **Color each session differently**: starts each profile one colour further along the scheme.
- **Outside VA colors** and its **Color**: the rows outside the value area take this colour, dimmed; grey unless you pick another. Off, they are coloured like the rest.
- **Highlight start/end**: outlines the cells of each profile's first and last block.
- **Highlight open** and **Highlight close**: fill the first block's cell at the opening price in the up colour, and the last block's cell at the closing price in the down colour.

![Another scheme, blocks only, solid lines and the highlights on](../evidence/tpo/tpo-colors-blocks-desktop.png)

#### TPO level lines

- **Line style**: draws the POC, VAH, VAL and midpoint lines **Solid**, **Dashed** or **Dotted**.

#### TPO profile

The **Profile** tab: how the value area is found and how its levels are drawn.

![The Profile tab of the TPO settings](../evidence/tpo/tpo-settings-profile-desktop.png)

- **Value Area**: the share of each profile's letters (or volume) inside the value area, from 1 to 100%.
- **Value area method**: **Two rows** grows it from the POC by whichever pair of rows, above or below, holds more. **One row** adds the larger neighbouring row at a time.
- **Value area from volume**: the POC becomes the row with the most volume, and the value area grows over the rows' volumes. Each candle's volume is spread over the rows it covers. A session without volume uses its letters.
- **Extend lines**: **Profile** ends the lines with the profile, **Session** at the end of its session, **To right edge** at the edge of the chart. **None** draws no lines; the price labels stay.
- **Midpoint**: a line at the middle of the profile's price range.
- **Point of Control (POC)**, **Value Area High (VAH)** and **Value Area Low (VAL)**: each can be switched off (its line and label go, the cells keep their colours) and has its own **Color**, **Thickness** (0 to 10 pixels; 0 is a hairline) and **Show label**.
- **Initial balance**: a bar left of the profile over the price range of its first two blocks.
- **Single prints**: a mark beside each row only one block traded.

![Lines extended to the right edge, the midpoint, a thick coloured POC and the initial balance](../evidence/tpo/tpo-profile-levels-desktop.png)

#### TPO volume

The **Volume** tab: a volume profile beside each TPO profile.

![The Volume tab of the TPO settings](../evidence/tpo/tpo-settings-volume-desktop.png)

- **Volume profile**: a bar beside every row that traded volume, right of the profile. Each profile's bars are scaled to its row with the most volume, which is drawn brighter than the rest. A profile without volume has none, and neither does one too close to the next to fit them.
- **Volume threshold** (under **Filters**): rows with less volume than this draw no bar. 0 shows every row that has volume.

#### TPO style

The **Style** tab: the price marker of the newest profile's point of control (POC).

![The Style tab of the TPO settings](../evidence/tpo/tpo-settings-style-desktop.png)

- **Axis label** (on by default): the POC's price on the price scale, in the POC colour.
- **Name label**: writes **POC** at the right edge of the chart, level with the axis label. It needs the axis label.
- **Price line**: a dotted line across the chart at the POC.

The marker follows the newest profile, whether or not it is in view.

![The volume profile, the name label and the price line](../evidence/tpo/tpo-volume-marker-desktop.png)

#### TPO visibility

The **Visibility** tab: which chart intervals show the TPO.

![The Visibility tab of the TPO settings](../evidence/tpo/tpo-settings-visibility-desktop.png)

- **All intervals** (on by default): the TPO shows whatever the chart's interval.
- **Intervals**: with All intervals off, press the button to tick the intervals that show the TPO. The list starts with the chart's interval.

On any other interval the chart shows plain candles, and the legend row says **Hidden on this interval**. The chart type stays Time Price Opportunity, so the profiles come back on a ticked interval.

![Plain candles on an interval the TPO is hidden on](../evidence/tpo/tpo-visibility-hidden-desktop.png)

## In the OpenMarket theme

The chart takes the colours of the **Mode** picked in [Settings](getting-started.md#the-settings-popup) (Dark, Gray, Light or Cream): its ground, grid, scales, crosshair, candles, High and Low labels and drawing labels. A change repaints it at once, drawings included. The legend is set in Barlow Semi Condensed (smaller on a phone).

![The chart, an indicator legend and a trend line in Dark](../evidence/theme/theme-openmarket-chart-detail-desktop.png)

## Legend

The one-line legend at the top of the chart shows the symbol, the open, high, low and close under the crosshair, the change and the volume, coloured by direction. Under it, every indicator drawn on the price pane (Volume included) has its own row, and the indicator panes below the chart have their own legends (see [Indicator legend rows](#indicator-legend-rows)).

## Indicators

Press **Indicators** in the chart toolbar to open the indicator browser over the chart, or press **Add indicator** in the side panel's Indicators section. Type to search by name, category or description, pick a card, and press **+ Add to chart**. The browser stays open so you can add more; close it with Escape, its close button or a click outside it.

The **Indicators** button shows how many studies the active chart has: built-in indicators, options studies and Pine scripts, hidden ones and ones off on this timeframe included. A chart has no limit on how many it can hold.

![The indicator browser: preview cards on the left, the selected indicator's details on the right](../evidence/indicator-browser/indicator-browser-popular-desktop.png)

- **Popular** has the built-in indicators: SMA, EMA and Bollinger Bands (Trend), VWAP and Volume (Volume), RSI and MACD (Momentum) and the [Order Book Heatmap](order-flow.md#order-book-heatmap) (Order flow). One that is already on the chart reads **Added**.
- **New** lists them newest first.
- **Mine** has **New Pine script**, which adds a script and opens the Pine editor ([Pine Script](pine.md)), and the [TradingView indicators](pine.md) your Vost server keeps.
- **Favorites** lists what you starred with the star button beside **Add to chart**.

**Active** (top right) lists what is on the chart, each with a button that opens its [settings](#indicator-settings). With an [assistant](assistant.md) set up, **Ask in your own words** offers questions to send to it.

![Active in workspace lists the chart's indicators](../evidence/indicator-browser/indicator-browser-active-desktop.png)

The side panel's Indicators section (**Panels**, then **Indicators**) lists the chart's indicators. A Pine script is named by the title in its code. Each row has a colour swatch, a gear (**Settings**) button, a show and hide button and a remove button, and its parameters (such as the period) edit live. RSI and MACD get their own panes under the chart, and so does a Pine script that is not drawn on the price.

Each of those panes has a small legend at its top-left with the indicator's name and its parameters (for example `RSI 14` or `MACD 12 26 9`; a Pine script shows its title and its input values), then the value of each plot in the plot's colour. The values follow the crosshair; with the crosshair off the chart they show the last bar, and a bar where a plot has no value shows `-`. The pane's price scale carries a label for each plot's last value and for fixed levels such as the RSI 30 and 70 lines or a Pine `hline`.

A new pane opens at a modest height, so the candles keep most of the chart. Drag the line between two panes to resize them: the size you set stays when you add, remove or hide other indicators or edit a Pine script.

![RSI, MACD and a Pine script in their own panes with legends and values at the crosshair](../evidence/chart-panes/chart-panes-crosshair-desktop.png)

### Indicator legend rows

Each indicator has a row in the chart's legend: its name and inputs (`EMA 200`, `BB 20, 2`, or a Pine title with its input values), then each plot's value in the plot's colour at the crosshair bar (the last bar with the crosshair away, `-` where there is no value). Rows for the price pane sit under the one-line legend in list order; an RSI, MACD or Pine pane keeps its own legend at the top of its pane.

Hover a row (or tap it on a touch screen) to show its buttons: the eye (**Hide** or **Show**), the gear (**Settings**, which opens the [settings dialog](#indicator-settings)), `{}` (**Source code**, Pine scripts only, which opens the Pine editor on that script), the bin (**Remove**) and `...`, a menu with Settings..., Source code..., Hide or Show and Remove. Escape, a click outside or a choice closes the menu. Double-click the name to open the settings. On an RSI, MACD or Pine pane the buttons stay shown while the mouse is anywhere over the pane's legend, gaps between the name and the values included, so you can move straight to them.

A hidden indicator keeps its row, dimmed, with `-` for its values, so you can show it again. An RSI, MACD or Pine pane that is hidden has no pane any more, so its dimmed row is listed with the price pane's rows. An indicator turned off for the current timeframe kind has no row. A Pine script that is still running or failed to run shows its name and no values.

Only the rows and the pane legends themselves take clicks (a pane's legend box is only as wide as its content): dragging the chart, drawing and zooming work as before everywhere else, including right below the rows and to the right of a pane's legend.

![The Volume and SMA 20 rows under the chart legend](../evidence/indicator-legend/indicator-legend-rows-desktop.png)

![A hovered row with its buttons, and the ... menu open](../evidence/indicator-legend/indicator-legend-menu-desktop.png)

![A hidden RSI keeps a dimmed row under the price pane's rows](../evidence/indicator-legend/indicator-legend-rsi-hidden-desktop.png)

### Indicator settings

The gear opens the settings dialog, titled with the indicator's short name (for example **EMA**, or a Pine script's title). Every change shows on the chart at once, and closing the dialog (the close button, Escape or a click outside it) keeps it. The row's own fields and show and hide button stay in step with it.

- **Search** (the magnifier) opens a field that keeps only the rows of the open tab whose label holds what you type, whatever the case. Escape in the field closes the search.
- **Pop out** (the panel button) turns the dialog into a panel that floats over the chart: drag it by its title bar, and keep using the chart behind it. It stays inside the window. Press the button again to go back.
- The small **?** beside a setting explains it, with a **Learn more** link to this page. Escape or a click outside closes the explanation.

![The EMA settings dialog on the Source tab](../evidence/indicator-settings/indicator-settings-inputs-desktop.png)

![A help popover open beside the Length setting](../evidence/indicator-settings/indicator-settings-help-desktop.png)

![The popped-out panel beside the chart](../evidence/indicator-settings/indicator-settings-popped-out-desktop.png)

The dialog has three tabs: **Source**, **Style** and **Visibility**. **Source** holds the inputs: one control per parameter of a built-in indicator (a value outside the allowed range, or text that is not a number, is refused in place with a message), or a Pine script's inputs once it has run. A Pine input with a tooltip in its script shows it behind its **?**.

#### Templates

The **Template** row shows **No template**, or the name of the saved template whose settings the indicator has now. A template holds the inputs (and a Pine script's Calculation settings), the style and the visibility. Its menu lists the templates of this kind of indicator (for a Pine script, of the script with that title), and:

- choosing a template applies it, and the **✕** beside it deletes it;
- **Save as template...** asks for a name, and asks before it overwrites one that exists;
- **Use these settings for new ones** (built-in indicators only) makes new indicators of this kind start from these settings, style included;
- **Reset to original settings** brings the inputs, style and visibility back to those saved for new ones, or else the built-in values (for a Pine script it clears the input, calculation and style overrides and shows it on all intervals).

![The Template menu with a saved template](../evidence/indicator-settings/indicator-settings-template-menu-desktop.png)

#### Moving average length

**Length** of an SMA is the number of bars averaged. Length of an EMA is its span: recent bars weigh more. A longer average is smoother and follows price more slowly.

#### Bollinger Bands inputs

**Length** is the number of bars behind the middle average and the standard deviation; **Std dev** is how many standard deviations the upper and lower bands sit from the middle.

#### VWAP settings

VWAP is the average price weighted by volume, counted from an anchor. Its **Source** tab is grouped into **Calculation**, **Display**, **Colors** and **Bands**, and shows only the rows that apply. A new VWAP uses **Session** and **Typical**; one saved before these settings existed uses **Auto** and looks as it did.

![The VWAP settings with Momentum fill and Color by direction](../evidence/indicator-settings/indicator-settings-vwap-source-desktop.png)

##### VWAP anchor period

The **Anchor period** is where the average starts again. All times are UTC.

| Anchor period | The average starts |
| --- | --- |
| **Auto** | each UTC day on intraday charts; on daily and longer charts it runs over the last **Bars** candles |
| **Session** | each UTC day |
| **Week** | Monday at 00:00 |
| **Month** | on the 1st |
| **Quarter** | on 1 January, April, July and October |
| **Year** | on 1 January |
| **Custom** | every **Bars** candles; loading older history does not move these points |
| **Highest high** | at the bar with the highest high among the last **Lookback** bars |
| **Lowest low** | at the bar with the lowest low among the last **Lookback** bars |
| **Highest volume** | at the bar with the most volume among the last **Lookback** bars |

![The Anchor period list](../evidence/indicator-settings/indicator-settings-vwap-anchor-list-desktop.png)

##### VWAP source

**Source** is the price of each bar that is averaged: **Typical** (the average of the high, low and close), **Open**, **High**, **Low** or **Close**.

![The Source list](../evidence/indicator-settings/indicator-settings-vwap-source-list-desktop.png)

##### VWAP momentum and direction

**Style** is **Line** or **Momentum fill**. Momentum fill shades the area between the VWAP and its value **Momentum length** bars earlier, in the **Rising** colour where the VWAP is at or above that value and in the **Falling** colour where it is below. **Color by direction** colours the line itself by the same rule; the **Style** tab then offers no line colour for it.

![A VWAP with Momentum fill and Color by direction](../evidence/indicator-settings/indicator-settings-vwap-momentum-desktop.png)

![The Style tab: the line colour follows the direction](../evidence/indicator-settings/indicator-settings-vwap-style-direction-desktop.png)

##### VWAP bands

**Show bands** draws lines above and below the VWAP, at up to three multiples of the volume-weighted standard deviation of the source since the anchor. A multiplier of 0 draws no band. Only the **Line** style draws them.

![A VWAP with bands at 1 and 2 standard deviations](../evidence/indicator-settings/indicator-settings-vwap-bands-desktop.png)

![The Bands help](../evidence/indicator-settings/indicator-settings-vwap-bands-help-desktop.png)

#### RSI length

The number of bars the average gain and loss are smoothed over. A shorter length swings more.

#### MACD periods

The MACD line is the **Fast** average minus the **Slow** one; **Signal** is the span of the average of that line, and the histogram is the line minus the signal.

#### Options study expiry

The [Order Book Heatmap](order-flow.md#order-book-heatmap) has no inputs.

The [GEX Profile, Expected Move, GEX Curve, Greek Exposure, Options Odds Cloud and Spot Exposures](options.md#studies-on-the-chart) have an **Expiry** input: **Nearest expiry** or **All expiries**.

#### Options Odds Cloud bands

[Options Odds Cloud](options.md#studies-on-the-chart) has **Inner band %** (50 at the start), **Middle band %** (68) and **Outer band %** (95): the chance, by the options market, of price ending inside each band at an expiry. Each takes 1 to 99. They are drawn widest first, whichever input holds the widest, and equal ones once.

#### Strike Breakdown expiry

[Strike Breakdown](options.md#studies-on-the-chart) shows one expiry, which its **Expiry** input counts from the nearest: **Nearest expiry** (the start), **2nd expiry** and so on to **8th expiry**. The choice keeps its place when an expiry passes: **2nd expiry** always means the one after the next. When fewer expiries lie ahead, nothing is drawn and the legend row says how many there are.

#### IV Rank position

[IV Rank](options.md#studies-on-the-chart) has **Position**: **Top left**, **Top right**, **Bottom left** or **Bottom right** (the start), the corner of the chart its gauge stands in.

#### IV Smile expiry

[IV Smile](options.md#studies-on-the-chart) shows one expiry, which its **Expiry** input counts from the nearest: **Nearest expiry** (the start), **2nd expiry** and so on to **8th expiry**. When fewer expiries lie ahead, nothing is drawn and the legend row says how many there are.

#### Greek Exposure greek

[Greek Exposure](options.md#studies-on-the-chart) also has **Greek**: **Delta**, **Gamma**, **Vanna** or **Charm**, the dealer exposure its bars show at each strike.

#### Strike Matrix expiries

[Strike Matrix](options.md#studies-on-the-chart) has **Expiries** (4 at the start, 1 to 8): how many columns its board has, the nearest expiry first.

#### Volatility Surface expiries

[Volatility Surface](options.md#studies-on-the-chart) has **Expiries** (4 at the start, 1 to 8): how many columns its grid has, the nearest expiry first.

#### Strike Lanes merge

[Strike Lanes](options.md#studies-on-the-chart) has **Merge calls and puts**, off at the start. Off: at each strike, the calls traded stand above the strike's line and the puts hang below it. On: one band of their sum is centred on the line, in the **Total** colour.

#### Flow by Strike side

[Flow by Strike](options.md#studies-on-the-chart) has **Side**: **Right** (the start) or **Left**, the chart edge its bars grow from. **Move to left** and **Move to right** in the legend row's menu change the same setting.

#### Options Dashboard position

[Options Dashboard](options.md#studies-on-the-chart) has **Position**: **Top left**, **Top right**, **Bottom left** (the start) or **Bottom right**, the corner of the chart its table stands in.

#### IV Term Structure position

[IV Term Structure](options.md#studies-on-the-chart) has **Position**: **Top left**, **Top right** (the start), **Bottom left** or **Bottom right**, the corner of the chart its small chart stands in.

#### Calculation settings

A Pine script that declares a timeframe also has **Timeframe** (the bars it runs on) and **Wait for timeframe closes** (on: a value shows only where its higher bar closes; off: the last value holds on every chart bar).

#### Line

The **Style** tab opens with **Line**. **Width** (1 to 4) sets the width of every line of the indicator at once; it is blank when the plots differ. **Smoothing effect** draws lines and areas as a curve (**Smooth**) or with straight segments (**Raw**, the default); step lines, circles, histograms and horizontal lines are not curved. The section's **Reset** goes back to Raw and each plot's own width.

![The Style tab of VWAP: Line, its plot, Plot settings and Price marker](../evidence/indicator-settings/indicator-settings-style-vwap-desktop.png)

#### Plot rows

Under **Plots** the tab has one row per plot of the indicator (a Pine script's `plot()` lines and `hline`s, once it has run; candle and bar plots, `bgcolor` bands, fills, markers and drawings have no row). Each row has a checkbox that turns the plot off (a hidden Pine plot still lets a `fill` between plots draw), a colour button, a plot type (Line, Line with breaks, Step line, Histogram, Area or Circles) and a **Price line** switch, which draws a line across the pane at the plot's last value. A style never reruns a Pine script.

![The plot type list of the EMA](../evidence/indicator-settings/indicator-settings-style-types-desktop.png)

![The EMA drawn as circles](../evidence/indicator-settings/indicator-settings-style-circles-desktop.png)

![A Bollinger Bands row with its Upper band turned off](../evidence/indicator-settings/indicator-settings-style-bb-desktop.png)

#### Colour and line

The colour button opens swatches, a custom colour, **Opacity**, and for line-drawn types the **Thickness** and **Line style**. A colour you pick replaces per-bar colours (the MACD histogram, Volume, a Pine script's conditional colours); an opacity alone fades them.

![The Style tab of an EMA with its colour popover open](../evidence/indicator-settings/indicator-settings-style-color-desktop.png)

![A Pine plot restyled to a red, thick, dashed line](../evidence/indicator-settings/indicator-settings-style-pine-desktop.png)

#### Plot settings

**Hide weekends** leaves the indicator out on Saturday and Sunday bars (UTC): its lines stop and no histogram bar is drawn there, while the candles stay. **Show indicator name in legend** and **Show indicator values in legend** choose what the indicator's legend row shows; its buttons stay either way.

![A VWAP with the weekends hidden on a 1h chart](../evidence/indicator-settings/indicator-settings-hide-weekends-desktop.png)

![A legend row without its name](../evidence/indicator-legend/indicator-legend-name-off-desktop.png)

#### Price marker

**Axis label** shows each plot's last value on the price scale. **Name label** adds the indicator's short name beside it (only while Axis label is on). **Price line** draws a line at the last value of every plot; each plot row has its own switch too.

![The indicator's name beside its value on the price scale, with its price line](../evidence/indicator-settings/indicator-settings-price-marker-desktop.png)

#### Output and input values

**Output values** sets the **Precision** (Default, or 0 to 8 decimals, on the price scale and in the legend). **Input values** sets whether the **Inputs in status line** show (off, an EMA's row reads "EMA" instead of "EMA 20").

#### Visibility by timeframe

The **Visibility** tab has an **All intervals** switch, on by default. Turn it off to show the indicator on chosen intervals only: the **Intervals** button (**1 selected**, say) opens a checklist of the standard intervals, your saved custom intervals and the chart's current one, which starts ticked. On an interval that is not ticked the indicator is not drawn at all: no lines, no pane and legend, no bar colours. It comes back when you move to one that is ticked. With none ticked it is drawn nowhere; turning **All intervals** back on forgets the list.

![The Visibility tab with All intervals off and the interval checklist open](../evidence/indicator-settings/indicator-settings-visibility-list-desktop.png)

![An RSI shown on 1d only, on a 1m chart: its pane is gone and the Pine pane stays](../evidence/indicator-settings/indicator-settings-rsi-hidden-desktop.png)

## Quick ranges and the Range picker

The bar under the chart has quick ranges **1D, 5D, 1M, 3M, 6M, YTD, 1Y, 5Y** and **All**. A button is disabled when the loaded bars do not reach that far back and the provider has no older bars to page in; while older bars can still load, a range that reaches before the first loaded bar is enabled, and clicking it loads older pages until the range is covered (or the provider's history starts), then zooms. **All** shows the bars loaded so far and does not page. See [how history loads](data.md#how-history-loads).

The **Range** control (in [the footer](getting-started.md#the-footer-in-openmarket) in the OpenMarket look, on [the toolbar row](getting-started.md#the-top-bar-in-flat) or in More in Flat) opens a From and To picker that crops the chart to a window. If the window lies outside the loaded bars, Vost fetches that span from the provider (Demo generates it). On a live chart the range pauses **Live** (with a note) and clearing it returns to the latest bars and Live.

![Quick ranges under the chart](../evidence/chart-range/chart-range-quick-desktop.png)

## Time zone clock

The clock at the right of the bar under the chart shows the time in a chosen zone. Click it to search and pick a time zone: every date on screen is then shown in that zone. Candle times themselves stay UTC. The choice is remembered.

![Picking a time zone](../evidence/zone-clock/zone-clock-list-desktop.png)

## Reset view

**Reset view** in the chart toolbar restores automatic price scaling on every pane and the default gap at the right edge, and shows a window sized to the timeframe: the last day on minute charts, the last 5 days on hourly charts and the last month on daily charts. Weekly and monthly charts show all the data, and so does any chart whose provider has no bars that far back. Reset view loads older pages first when the window reaches before the loaded bars. A freshly loaded chart opens on the same window. The [price scale mode](#price-scale) you chose is kept.

![A chart after Reset view](../evidence/chart-reset/chart-reset-reset-desktop.png)

## Price scale

The price scale of the main chart has four modes: **Linear**, **Logarithmic**, **Percent** (the scale shows the change from the first visible bar) and **Indexed to 100** (the first visible bar is 100). Right-click the chart, empty area or price scale, and pick one under **Price scale**; the same group has **Auto (fits data to screen)**. Drawings, alert lines, price lines, the countdown and **Add alert at** stay at the right price in every mode (the price under the pointer, never a percentage). Indicator panes stay linear.

While the pointer is over the price scale, two small buttons show at its bottom: **A** (auto fit, lit while on; dragging the scale turns it off) and **L** (logarithmic, lit while on). They hide when the pointer leaves. On a touch screen, tap the price scale to show them and tap elsewhere to hide them. Switching between linear and logarithmic keeps a range you set by hand; switching to or from a percent mode fits the data again. The mode is remembered per chart, in each saved layout and after a reload; **Reset view** keeps it and turns auto fit on.

![The A and L buttons over the price scale](../evidence/price-scale/price-scale-buttons-desktop.png)

![The right-click menu with the Price scale group](../evidence/price-scale/price-scale-menu-desktop.png)

![The same chart in Percent mode, the trend line still on its candles](../evidence/price-scale/price-scale-percent-desktop.png)

## Screenshot and CSV export

In the chart toolbar, **Screenshot (PNG)** saves the chart as an image and **Export candles as CSV** saves the loaded bars. With several charts you can also download every chart's data ([Layouts](layouts.md#download-chart-data)). **Show backtest trades** toggles the trade markers from the last backtest ([Backtesting](backtesting.md)).

## Switching symbol

Switching to another symbol on the same timeframe keeps the dates and zoom you were looking at, including any empty space you had scrolled past the last bar (a chart following the latest bar keeps following the new symbol's latest bar, with the same gap on the right), and older bars load if the window needs them. Changing the timeframe, or opening a dataset, opens the chart on the timeframe's window (a chart limited by the Range picker shows its whole range).

![The same dates after switching symbol](../evidence/symbol-view/symbol-view-back-after-desktop.png)

## Live candles

Charts open live on their own for providers that support it: the **Live** dot in the chart toolbar streams new candles (green when live, amber while connecting, red on an error, grey when off; hover it for the state in words). Turning Live off sticks for that chart through symbol, timeframe and provider changes until you turn it back on, and picking a chart range pauses it until you clear the range. The server keeps one exchange connection per feed and shares it between tabs, reconnects by itself and backfills the bars a drop missed. Live works on built timeframes too ([Timeframes](timeframes.md)). When live fails, the error goes to the inbox. See [how often data updates](data.md#how-often-data-updates).

## Countdown to bar close

While the last candle is still forming, a small label under the last price shows the time left until it closes, ticking every second (`04:37`, `03:12:09`, or `2d 05h` for a day or more). It takes the colour of the last-price label and is hidden in replay or when the last price is off the visible scale. Turn it off with **Countdown to bar close** in Settings. Stock bars count to the bar's nominal end (a day, a week, a calendar month), not to the exchange's session close.

![The countdown under the last price](../evidence/bar-countdown/bar-countdown-1m-desktop.png)

## High and low price labels

Two labels on the price scale, **High** and **Low**, show the highest and lowest price of the candles currently on screen. They follow you as you scroll and zoom, and as live candles arrive, and are hidden in an empty view. Turn them off with **High and low price labels** in Settings.

![The High and Low labels on the price scale](../evidence/high-low/high-low-default-desktop.png)

## Connection light

The connection light (a dot in [the footer](getting-started.md#the-footer-in-openmarket) in the OpenMarket look, on [the nav row](getting-started.md#the-top-bar-in-flat) in Flat) shows whether each exchange's price history, symbol lookup and live stream work right now. Click it for latency, the last good time, the error text and a **Test now** button. The server checks about once a minute (`VOST_STATUS_INTERVAL=0` turns that off).

![The connection status popover](../evidence/conn-status/conn-status-open-desktop.png)
