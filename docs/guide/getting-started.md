# Getting started

## Run it

With Docker: `docker compose up -d`. Without: `npm install`, `npm run build`, `npm start`. Then open <http://localhost:8787>. No account and no key is needed. The README has the full [quick start](../../README.md#quick-start) and [deployment](../DEPLOYMENT.md) covers hosting it.

## Your first chart

Vost opens on a chart. To see something at once, pick the **Demo (offline)** provider in the chart toolbar: it makes synthetic candles with no network. To chart real data, pick a provider such as Binance, type or search a symbol; the chart loads by itself (the **Chart data** button has a **Load** button to reload). To chart your own file, press **Import CSV** in the profile **Menu** (see [Data](data.md)).

![The chart page in Dark: the two-row top bar, the drawing rail, the watchlist and the footer](../evidence/appearance/appearance-dark-chart-desktop.png)

## The top bar

### The top bar in OpenMarket

Vost has one layout, named OpenMarket after the look it follows. The [Mode](#appearance) changes how it is painted, not where things are. The [Look](#appearance) does too, with one difference: OpenMarket has a [footer bar](#the-footer-in-openmarket), and [Flat](#the-top-bar-in-flat) has none and keeps its controls at the top. The top of the app is two rows. The **global nav** row holds the Vost logo, your open [layout tabs](layouts.md#tabs) with their menu ([Layouts](layouts.md)) and, at its right end, the **Search or ask anything** box (the [command palette](#command-palette); a magnifier icon on narrow screens), the **Inbox** (a bell, for messages and errors) and a profile-style **Menu** button (a person icon) whose pop-up holds **Settings**, **Import CSV** (see [Data](data.md)) and the [**Appearance** rows](#appearance-in-the-profile-menu).

The **chart toolbar** row under it holds, from left to right:

- **Symbol search**, the **Provider** menu and the **timeframe picker**. See [Timeframes](timeframes.md).
- **Select layout**: how many charts to show. See [Layouts](layouts.md).
- **Indicators**, which opens the [indicator browser](charts.md#indicators) and shows how many studies the chart has, and **Options** and **Layers**, which open the side panel on its [Options](options.md) and Objects sections.
- At the right, **Chart data** (the database icon, which shows a spinner while loading): a small pop-up with the loaded date range and bar count, the **Build** switch ([Timeframes](timeframes.md)), the **Number of bars** menu when history loads all at once instead of by scrolling (500 to 20k bars; see [Data](data.md#how-history-loads)) and **Load**, which reloads the data.
- A **Watchlist** button.
- **Live**, a dot that streams new candles and is on by default for markets that support it: green when live, amber while connecting or reconnecting, red on an error (click it to open the inbox) and grey when off. Hover it for the state in words. See [Charts](charts.md).
- **Replay** (see [Bar replay](replay.md)), **Pine Editor** ([Pine Script](pine.md)) and **Alerts**, which opens the side panel on its Alerts section ([Alerts](alerts.md)).
- **Panels**, a menu of the eight side panel sections grouped under **Lists**, **Order flow**, **Stats**, **News & chat** and **Yours**, and **More** once some controls have folded away.

At 1160px and below the panel buttons are icons only, and Provider, Live and Replay fold into **More**, which also names the version at 600px and below. If the left part of the toolbar row is still too wide it scrolls sideways while the right group stays put. Undo, Redo, GitHub, Range, the connection light and Help are in [the footer](#the-footer-in-openmarket) in the OpenMarket look, and [in the top bar](#the-top-bar-in-flat) in the Flat look.

![The top area: the nav row over the chart toolbar row](../evidence/theme/theme-openmarket-top-area-desktop.png)

![The profile menu](../evidence/theme/theme-openmarket-profile-menu-desktop.png)

#### Appearance in the profile menu

Under **Appearance**, **Look**, **Mode** and **Color Theme** show what is in use; click a row to open its list. **Look** offers [OpenMarket and Flat](#appearance), **Mode** offers Dark, Gray, Light and Cream. **Color Theme** offers the eight candle palettes, each with its up and down colours, and **Shuffle colors**, which applies one of the other seven at random. Picking a look, a mode or a palette repaints at once and closes the menu; Shuffle leaves it open, so you can press it again. These are the same settings as [**Look**, **Mode** and **Chart colors**](#appearance) in Settings, and they are kept the next time you open Vost. By keyboard, Enter or Space opens a list, the up and down arrows move in it, and Escape closes the list, then the menu.

![The profile menu in Cream](../evidence/appearance/appearance-menu-desktop.png)

![The Color Theme list](../evidence/appearance/appearance-menu-color-theme-desktop.png)

![The Mode list](../evidence/appearance/appearance-menu-mode-desktop.png)

![The Look list](../evidence/appearance/appearance-menu-look-desktop.png)

![The Chart data pop-up](../evidence/topbar/topbar-data-open-desktop.png)

On a phone the rows are 54px and 48px high:

![The top area on a phone](../evidence/theme/theme-openmarket-top-area-narrow.png)

### Command palette

Press **Ctrl+K** (**Cmd+K** on a Mac), or click **Search or ask anything** in the top bar, to find and run things without leaving the keyboard. It opens from anywhere, also while you type in a field or in the Pine editor, and the same keys close it. **Up** and **Down** move (and wrap), **Enter** runs the highlighted row, **Escape** closes it and puts the cursor back where it was, and a click outside closes it too.

Before you type, it lists the current symbol and your active watchlist's symbols, your favorite drawing tools (or the ones with [shortcuts](drawings.md#tool-shortcuts)), **Alerts**, **Replay**, the **Pine Editor**, the **Assistant** and the manual.

![The command palette as it opens](../evidence/command-palette/command-palette-home-desktop.png)

Type to search everything, with a count per section:

- **Drawing tools**: picking one arms it on the active chart, as on the drawing rail.
- **Settings**: a page opens Settings there. **Countdown to bar close**, **High and low price labels** and **Show Draw by holding at start** are switches that flip in place, with the palette still open.
- **Layouts**: your recently used [layouts](layouts.md).
- **Markets**: the same search as the symbol box; picking one opens it on the active chart.

![Searching for a drawing tool](../evidence/command-palette/command-palette-tools-desktop.png)

![A setting switched off from the palette](../evidence/command-palette/command-palette-toggle-off-desktop.png)

When nothing matches, **Ask the assistant** sends your text to the [assistant](assistant.md).

![The command palette on a phone](../evidence/command-palette/command-palette-home-narrow.png)

### The footer in OpenMarket

A footer bar runs along the bottom of the page, under the bottom dock, at every screen width. On the left are **Undo** and **Redo** (for drawings on the active chart, the same as Ctrl+Z and Ctrl+Shift+Z) and **GitHub** (a star). On the right are **Range** (shows a time window of the active chart; while a range is on, **Clear range** sits beside it), the **connection light** and **Help**. The connection list and the Range panel open upward. The bar under each chart keeps the quick ranges and the clock.

![The footer under the dock](../evidence/theme/theme-openmarket-footer-desktop.png)

![The connection list opened from the footer](../evidence/theme/theme-openmarket-footer-conn-desktop.png)

![The footer on a phone](../evidence/theme/theme-openmarket-footer-narrow.png)

![The Range panel opened from the footer on a phone](../evidence/theme/theme-openmarket-footer-range-narrow.png)

### The top bar in Flat

The [Flat look](#appearance) has no footer, so the chart and the dock get its height, and the footer's controls are at the top:

- **Undo** and **Redo** start the toolbar row's right group.
- **Range**, with **Clear range** beside it while a range is on, follows **Layers** on the toolbar row. Its panel opens downward. If the row is too narrow, scroll its left part sideways to reach it.
- The **connection light** is on the nav row, just before **Trade**.
- **Help** and **GitHub** are rows of the profile **Menu**, above **Appearance**.

At 600px and below, Undo, Redo and Range are rows of **More**.

![The chart page in Flat: no footer, with Range, Undo and Redo on the toolbar row](../evidence/appearance/appearance-flat-dark-chart-desktop.png)

![The profile menu in Flat, with Help and GitHub](../evidence/appearance/appearance-flat-menu-desktop.png)

![The Range panel opened from the toolbar row](../evidence/appearance/appearance-flat-range-desktop.png)

![The connection list opened from the nav row](../evidence/appearance/appearance-flat-conn-desktop.png)

![The top area in Flat on a phone](../evidence/responsive/responsive-flat-360x740-desktop.png)

![More on a phone in Flat, with Undo, Redo and Range](../evidence/responsive/responsive-flat-360x740-more-desktop.png)

## The manual

The **Help** button (the question mark at the right end of [the footer](#the-footer-in-openmarket); in the Flat look, a row of the profile **Menu**) opens the manual in a new tab at `/docs` on your own Vost server. It is this guide and the reference docs it links, with all the screenshots, built into the app, so it works with no internet connection, in Docker and with `npm start`, and it always matches the running version (the version shows in its header). A side list names every page and marks the current one, and **Back to chart** returns to the chart. **Search the manual**, in the header of every page, finds the sections of the guide and the reference docs that hold every word you type, and lists each with its page, heading and an excerpt. Click one, or pick it with the arrow keys and press **Enter**, to jump to it. Press **/** to put the cursor in the box and **Escape** to clear it. The search works offline too. Press **F1** on any Vost page (the chart or the strategy maker) to open the same manual in a new tab, even while typing in a field or with a dialog open. Links to files that are not part of the manual (the README, the licence) open on GitHub at the tag of your version.

![The manual's index page](../evidence/docs/docs-index-desktop.png)

![Searching the manual for replay](../evidence/docs/docs-search-desktop.png)

## The Settings popup

**Settings** is in the profile **Menu** at the right end of the nav row (the menu also changes the look, the mode and the chart colours [without opening it](#appearance-in-the-profile-menu)). It lists its pages on the left and shows the chosen one on the right; on a phone the pages are a row above it, which scrolls sideways. Under **App** are [Appearance](#appearance), [Charts](#charts), [Keyboard shortcuts](#keyboard-shortcuts), [Performance](#performance) and [Backup](#backup). Under **Help**, **Manual** opens [the manual](#the-manual) and **Release notes** opens the releases on GitHub, each in a new tab. A choice applies at once, with no Save button. Escape, the close button or a click outside closes the popup.

### Appearance

The popup opens here. **Look** has two pictures:

- **OpenMarket** (the default): panels edged by thin lines.
- **Flat**: the frame, panels, cards, menus and dialogs have no border lines; steps in the background shade set them apart, and the **Dark** mode is darker. Gray, Light and Cream keep their colours. Input fields, checkboxes, focus rings and the lines between chart panes keep their edges. There is no footer bar: [its controls are at the top](#the-top-bar-in-flat). Buttons, fields, menu rows and dialogs share one set of sizes and corners, and the chosen item is shaded the same way everywhere.

The choice applies at once, is kept the next time you open Vost and is followed by [the manual](#the-manual).

![Flat in Dark with two charts and the dock open](../evidence/appearance/appearance-flat-dark-panels-desktop.png)

![OpenMarket in Dark, the same view](../evidence/appearance/appearance-openmarket-dark-panels-desktop.png)

![The Appearance page with Flat picked](../evidence/appearance/appearance-flat-dark-settings-desktop.png)

![Flat in Light](../evidence/appearance/appearance-flat-light-chart-desktop.png)

**Mode** is the colours of the whole app, picked from four pictures:

- **Dark** (the default): a near-black ground with a near-white accent.
- **Gray**: a softer blue-grey dark.
- **Light**: a white ground with dark ink.
- **Cream**: a warm paper ground with deep teal ink.

A choice repaints the app, the chart (its ground, grid, scales, crosshair, legend, candles and drawing labels) and the Pine editor at once, with no reload, and is kept the next time you open Vost. The watchlist, alerts, inbox, backtest results, optimizer, Monte Carlo, the Pine pane, the strategy maker and [the manual](#the-manual) follow the mode too. Checkboxes, radio buttons, the arrows of number fields and date fields are drawn in the mode's colours too, and in Chrome and Edge an opened dropdown list looks like the app's own menus (Firefox and Safari show the system list). The fonts (Inter, Roboto Mono and, for the chart legend, Barlow Semi Condensed) come with the app, so nothing is fetched from the internet. Earlier versions offered a Classic and an OpenMarket theme: whichever you had, you now start in Dark.

![The Appearance page with Dark picked](../evidence/appearance/appearance-dark-settings-desktop.png)

![The Appearance page with Light picked](../evidence/appearance/appearance-light-settings-desktop.png)

![Dark: the chart](../evidence/appearance/appearance-dark-chart-desktop.png)

![Gray: the chart](../evidence/appearance/appearance-gray-chart-desktop.png)

![Light: the chart](../evidence/appearance/appearance-light-chart-desktop.png)

![Cream: the chart](../evidence/appearance/appearance-cream-chart-desktop.png)

![The Pine editor in Cream](../evidence/appearance/appearance-cream-pine-desktop.png)

![The manual in Cream](../evidence/theme-screens/theme-screens-cream-manual-desktop.png)

**Chart colors** is one of **Volt**, **Terracotta** (the default), **Seoul**, **Shanghai**, **Classic**, **Sourgum**, **Carbon** or **Quartz**. It colours the candles, their wicks and borders, the volume bars and the trade markers on every chart, including the strategy maker's, and the equity curves and the optimizer's heatmap, in every mode. Most palettes use slightly different shades on a dark ground (Dark, Gray) and on a light one (Light, Cream). Terracotta, for example, draws rising candles orange and falling ones light grey in Dark, and teal and red in Cream. A choice repaints the open charts at once and is kept the next time you open Vost. A colour you set yourself in an indicator's style still wins.

![The Chart colors pictures with Terracotta picked](../evidence/appearance/appearance-chart-colors-settings-desktop.png)

![Cream with the Seoul palette: rising candles red, falling ones blue](../evidence/appearance/appearance-cream-seoul-desktop.png)

### Charts

**Chart history** is **Load as you scroll back** (the default; older bars load in pages as you scroll or zoom back) or **Load all bars at once** (the **Number of bars** menu then sets how many bars load); see [Data](data.md#how-history-loads). **Countdown to bar close** and **High and low price labels** turn those labels on the price scale on and off. **Show Draw by holding at start** (on at first) opens the [Draw by holding](drawings.md#draw-by-holding) box each time Vost opens. Under **Pine scripts**, **Higher timeframes on the live bar** is **Follow the forming bar (as TradingView)** (the default) or **Only finished bars (no repaint)**, which keeps a script that declares a higher timeframe from changing its live bar later (see [Repainting](pine.md#repainting)). The chart history choice reloads the open charts and the Pine choice re-runs their Pine indicators.

![The Charts page with Load all bars at once picked](../evidence/settings/settings-charts-desktop.png)

![The Pine scripts card with Only finished bars picked](../evidence/settings/settings-pine-finished-desktop.png)

### Keyboard shortcuts

Every keyboard shortcut, grouped by where it works: General (**Ctrl+K** opens the [command palette](#command-palette)), the chart and drawings, layouts, help and the [strategy maker](strategy-maker.md). On a Mac the page shows Cmd for Ctrl and Option for Alt. The [drawing tool shortcuts](drawings.md#tool-shortcuts) are under the chart and drawings.

![The Keyboard shortcuts page](../evidence/settings/settings-shortcuts-desktop.png)

### Performance

Under **Heavy jobs**, **Run backtests, optimizer, Monte Carlo and the strategy maker on** is **Browser** (the default; runs in this tab and stops when the tab closes), **Server** (keeps running when the tab closes, and the result shows when you reopen the chart or the strategy maker) or **Auto** (each kind of job runs where the benchmark found it faster). **Run benchmark**, under the choices, times five standard jobs in this browser and on the server and shows both times side by side (see [Where heavy jobs run](backtesting.md#where-heavy-jobs-run)). Pine and custom-code strategies follow this switch too, so on Server (or when Auto picks it) their code runs on the server machine (see [Running user code on the server](../DEPLOYMENT.md#running-user-code-on-the-server)); only chart indicators always run in the browser. A choice applies to the next job.

![The Performance page with Server picked](../evidence/settings/settings-heavy-jobs-server-desktop.png)

![The Performance page after a benchmark, with Auto picked](../evidence/benchmark/benchmark-auto-desktop.png)

### Backup

**Backup** saves everything the Vost server keeps to one file, and brings it back. It shows how large the data is.

**Download backup** gives a `vost-backup-<version>-<date>.tar.gz` file: settings, layouts, drawings and their pictures, alerts, the Paper account, Pine, the strategy maker, job results, recorded candles and options history. It can be large, and the download starts after the server has copied its databases. It is an ordinary archive, so `tar -xzf` opens it. Keep it somewhere safe: it holds all your data.

![Settings, Backup](../evidence/backup/backup-page-desktop.png)

**Restore from file...** asks you to confirm, uploads a backup and checks it. A file that is not a Vost backup, is damaged or was made by a newer Vost is refused, and nothing changes. A good one waits: **restart the Vost server** to finish. The restore replaces all your data, so changes you make between the upload and the restart are lost. Until the restart, **Cancel restore** drops it. After the restart, reload any Vost tab that was left open.

![A restore waiting for the server to restart](../evidence/backup/backup-waiting-desktop.png)

The data from before the restore is not deleted: it is in a `.before-restore-<number>` folder inside the data folder ([Deployment](../DEPLOYMENT.md) says how to remove or go back to it).

## The side panel

The side panel has eight sections: **Watchlist** ([Watchlist](watchlist.md)), **Data and library** ([Data](data.md)), **Indicators** ([Charts](charts.md)), **Options** ([Options](options.md)), **Orderbook** ([Order flow](order-flow.md#orderbook-and-dom)), **Objects** ([Drawings](drawings.md#objects)), **Alerts** ([Alerts](alerts.md)) and **Assistant** ([Assistant](assistant.md)). Open it from the chart toolbar: **Options**, **Layers** (Objects), the **Watchlist** button, or any of the eight sections, Indicators among them, from the **Panels** menu, which lists them in two columns (one on a phone): **Lists** (Watchlist, Options), **Order flow** (Orderbook) and **Stats** (Data and library), then **News & chat** (Assistant) and **Yours** (Indicators, Objects, Alerts). Clicking the open section's button again closes the panel. The panel has a header with the section's name, the eight section buttons and a **Close sidebar** button. At 900px and below it opens as a drawer, and on a phone as a sheet from the bottom of the screen; close it with that button, Escape or a tap outside it. Drag its edge to resize it; double-click the handle to reset.

![The Panels menu](../evidence/theme/theme-openmarket-panels-menu-desktop.png)

![The side panel with its header](../evidence/theme/theme-openmarket-drawer-desktop.png)

![The panel as a bottom sheet on a phone](../evidence/theme/theme-openmarket-drawer-narrow.png)

## The bottom dock

Below the chart: **Backtest**, **Optimizer** and **Results** tabs ([Backtesting](backtesting.md)). The dock starts collapsed: click a tab or the arrow to open it. It is as wide as the chart, so the side panel and the Pine editor keep the full height beside it. Drag the small bar at its top edge to resize it.

![The dock under the chart](../evidence/theme/theme-openmarket-dock-desktop.png)

## Small screens

At 900px and below the Pine editor is a dialog, dialogs fit phones and the layout shows one chart at a time. Below 600px the chart toolbar has a **Drawing tools** button ([Drawings](drawings.md)).

![Vost on a phone-sized screen](../evidence/responsive/responsive-360x740-desktop.png)

## What is saved where

The Vost server keeps your settings (the [Settings popup](#the-settings-popup) included), chart layout and named layouts, drawings, imported datasets, watchlists, and the alert sound and seen state in its data folder, next to price alerts, Pine libraries and recorded candles. They follow you to another browser or device and survive clearing site data, and Vost cannot start without its server: it then shows a page saying the server cannot be reached, with a Retry button. If saving fails while you work, a message says so and Vost keeps trying. The [strategy maker](strategy-maker.md)'s marked trades, find form and trained model are kept there too (its **Export** still saves them to a file). Pictures added to drawings are kept there too, in a `images/` folder. To keep a copy of all of it, or move it to another server, use [Backup](#backup). Data an older version kept in this browser is moved to the server once, at the first start, and the inbox says so (the strategy maker says so on its own page). See [Alerts](alerts.md), [Pine Script](pine.md) and [Data](data.md).
