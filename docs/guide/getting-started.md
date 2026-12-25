# Getting started

## Run it

With Docker: `docker compose up -d`. Without: `npm install`, `npm run build`, `npm start`. Then open <http://localhost:8787>. No account and no key is needed. The README has the full [quick start](../../README.md#quick-start) and [deployment](../DEPLOYMENT.md) covers hosting it.

## Your first chart

Vost opens on a chart. To see something at once, pick the **Demo (offline)** provider in the top bar: it makes synthetic candles with no network. To chart real data, pick a provider such as Binance, type or search a symbol; the chart loads by itself (the **Chart data** button has a **Load** button to reload). To chart your own file, press **Import CSV** (see [Data](data.md)).

![The chart with the top bar, side rail and dock](../evidence/chart/chart-desktop.png)

## The top bar

From left to right (on narrow screens the less used controls move into a **More** menu):

- **Select layout** and the **layout name**: pick how many charts to show and manage named layouts. See [Layouts](layouts.md).
- The Vost logo with the running version.
- **Symbol search**, the **Provider** menu and the **timeframe picker**. See [Timeframes](timeframes.md).
- **Chart data** (the database icon, which shows a spinner while loading) opens a small pop-up with the loaded date range and bar count, the **Build** switch ([Timeframes](timeframes.md)), the **Number of bars** menu when history loads all at once instead of by scrolling (500 to 20k bars; see [Data](data.md#how-history-loads)) and **Load**, which reloads the data.
- **Live** is a dot that streams new candles and is on by default for markets that support it: green when live, amber while connecting or reconnecting, red on an error (click it to open the inbox) and grey when off. Hover it for the state in words. See [Charts](charts.md).
- **Replay** starts bar replay. See [Bar replay](replay.md).
- **Import CSV**. See [Data](data.md).
- The **connection light**, the **Inbox** (messages and errors), the **Pine Editor** button, the **Alerts** bell, the **Help** button (a question mark) and the **Settings** gear at the right end of the bar (see [The Settings popup](#the-settings-popup)). See [Charts](charts.md), [Pine Script](pine.md) and [Alerts](alerts.md). **Help** opens this guide (see [The manual](#the-manual)); on a phone-width screen it is in the **More** menu.

![The Chart data pop-up under the top bar](../evidence/topbar/topbar-data-open-desktop.png)

### The top bar in OpenMarket

With the OpenMarket theme the top of the app is two rows. The **global nav** row on top holds the Vost logo, the **layout name** menu and, at its right end, the **Inbox** (a bell) and a profile-style **Menu** button (a person icon) whose pop-up holds **Settings** and **Import CSV**. The **chart toolbar** row under it holds **Symbol search** and the **Provider** menu, the **timeframe picker**, **Select layout**, **Indicators** and **Layers** (they open the side panel on its Indicators and Object tree sections), then at the right **Chart data**, a **Watchlist** button, **Live**, **Replay**, **Pine Editor**, **Alerts**, **Panels** (a menu of the five side panel sections) and, once some controls have folded away, **More**. At 1160px and below the panel buttons are icons only. There is no icon rail at the right edge (see [The side panel](#the-side-panel)), and Undo, Redo, GitHub, Range, the connection light and Help are in [the footer](#the-footer-in-openmarket). At 1160px and below Provider, Live and Replay fold into **More**, which also names the version at 600px and below; if the left part of the toolbar row is still too wide it scrolls sideways while the right group stays put. Switching theme re-arranges the controls at once with no reload.

![The OpenMarket top area: the nav row over the chart toolbar row](../evidence/theme/theme-openmarket-top-area-desktop.png)

![The OpenMarket profile menu](../evidence/theme/theme-openmarket-profile-menu-desktop.png)

On a phone the rows are 54px and 48px high:

![The OpenMarket top area on a phone](../evidence/theme/theme-openmarket-top-area-narrow.png)

### The footer in OpenMarket

With the OpenMarket theme a footer bar runs along the bottom of the page, under the bottom dock, at every screen width. On the left are **Undo** and **Redo** (for drawings on the active chart, the same as Ctrl+Z and Ctrl+Shift+Z) and **GitHub** (a star). On the right are **Range** (shows a time window of the active chart; while a range is on, **Clear range** sits beside it), the **connection light** and **Help**. The connection list and the Range panel open upward. The bar under each chart keeps the quick ranges and the clock, without a Range button of its own.

![The OpenMarket footer under the dock](../evidence/theme/theme-openmarket-footer-desktop.png)

![The connection list opened from the footer](../evidence/theme/theme-openmarket-footer-conn-desktop.png)

![The footer on a phone](../evidence/theme/theme-openmarket-footer-narrow.png)

![The Range panel opened from the footer on a phone](../evidence/theme/theme-openmarket-footer-range-narrow.png)

## The manual

The **Help** button (the question mark left of the Settings gear; in OpenMarket at the right end of [the footer](#the-footer-in-openmarket)) opens the manual in a new tab at `/docs` on your own Vost server. It is this guide and the reference docs it links, with all the screenshots, built into the app, so it works with no internet connection, in Docker and with `npm start`, and it always matches the running version (the version shows in its header). A side list names every page and marks the current one, and **Back to Vost** returns to the chart. Press **F1** on any Vost page (the chart, the compare page or the strategy maker) to open the same manual in a new tab, even while typing in a field or with a dialog open. Links to files that are not part of the manual (the README, the licence) open on GitHub at the tag of your version.

![The Help button in the top bar](../evidence/docs/docs-bar-desktop.png)

![The manual's index page](../evidence/docs/docs-index-desktop.png)

## The Settings popup

The gear at the right end of the top bar opens **Settings** (in OpenMarket it is in the profile **Menu** at the right end of the nav row). Its **Appearance** section holds **Theme**: **Classic** (the default; the Vost look with a deep black ground and a blue accent) or **OpenMarket** (neutral dark greys with a near-white accent, set in Inter and Roboto Mono, with a Barlow Semi Condensed chart legend). A choice repaints the app, the chart (its ground, grid, scales, crosshair, legend and drawing labels) and the Pine editor at once, with no reload, and is kept the next time you open Vost; OpenMarket also restyles dialogs, menus, tooltips, toasts, buttons, inputs, tabs, checkboxes and radios (see the indicator settings dialog below). The watchlist, alerts, inbox, backtest results, optimizer, Monte Carlo, the Pine pane, the compare page, the strategy maker and [the manual](#the-manual) follow the theme too, with its colours, fonts and control shapes; the fonts come with the app, so nothing is fetched from the internet. The [region by region check](../spikes/openmarket-theme/README.md#final-check) lists where it still differs from its reference. Its **Charts** section holds **Chart history**: **Load as you scroll back** (the default; older bars load in pages as you scroll or zoom back) or **Load all bars at once** (the **Number of bars** menu then sets how many bars load). Its **Pine scripts** section holds **Higher timeframes on the live bar**: **Follow the forming bar (as TradingView)** (the default) or **Only finished bars (no repaint)**, which keeps a script that declares a higher timeframe from changing its live bar later (see [Repainting](pine.md#repainting)). Its **Heavy jobs** section holds **Run backtests, optimizer, Monte Carlo and the strategy maker on**: **Browser** (the default; runs in this tab and stops when the tab closes), **Server** (keeps running when the tab closes, and the result shows when you reopen the chart or the strategy maker) or **Auto** (each kind of job runs where the benchmark found it faster). **Run benchmark**, under the choices, times five standard jobs in this browser and on the server and shows both times side by side (see [Where heavy jobs run](backtesting.md#where-heavy-jobs-run)); Pine and custom-code strategies follow this switch too, so on Server (or when Auto picks it) their code runs on the server machine (see [Running user code on the server](../DEPLOYMENT.md#running-user-code-on-the-server)); only chart indicators always run in the browser. A choice applies at once, with no Save button; the chart history choice reloads the open charts and the Pine choice re-runs their Pine indicators. A heavy-jobs choice applies to the next job. Escape, the close button or a click outside closes the popup. See [Data](data.md#how-history-loads).

![The Settings popup](../evidence/settings/settings-open-desktop.png)

![The Appearance section with OpenMarket picked](../evidence/theme/theme-openmarket-settings-desktop.png)

![The indicator settings dialog in the OpenMarket theme](../evidence/theme/theme-openmarket-indicator-settings-desktop.png)

![The chart page in the OpenMarket theme](../evidence/theme/theme-openmarket-chart-desktop.png)

![The Pine editor in the OpenMarket theme](../evidence/theme/theme-openmarket-pine-desktop.png)

![Backtest results in the OpenMarket theme](../evidence/theme-screens/theme-screens-backtest-results-desktop.png)

![The manual in the OpenMarket theme](../evidence/theme-screens/theme-screens-manual-desktop.png)

![The Pine scripts section with Only finished bars picked](../evidence/settings/settings-pine-finished-desktop.png)

![The Heavy jobs section with Server picked](../evidence/settings/settings-heavy-jobs-server-desktop.png)

![The Heavy jobs section after a benchmark, with Auto picked](../evidence/benchmark/benchmark-auto-desktop.png)

## The side panel

The icon rail at the right edge opens five sections: **Watchlist** ([Watchlist](watchlist.md)), **Data and library** ([Data](data.md)), **Indicators** ([Charts](charts.md)), **Object tree** ([Drawings](drawings.md)) and **Assistant** ([Assistant](assistant.md)). Click the open section's icon again to collapse the panel. On narrow screens (900px and below) the same buttons open the panel as a drawer. Drag its edge to resize it; double-click the handle to reset.

With the OpenMarket theme the panel is opened from the chart toolbar instead: **Indicators**, **Layers** (the Object tree), the **Watchlist** button, or any of the five sections from the **Panels** menu. Clicking the open section's button again closes the panel. The panel has a header with the section's name, the five section buttons and a **Close sidebar** button. On a phone it opens as a sheet from the bottom of the screen; close it with that button, Escape or a tap outside it.

![The Panels menu in OpenMarket](../evidence/theme/theme-openmarket-panels-menu-desktop.png)

![The OpenMarket drawer with its header](../evidence/theme/theme-openmarket-drawer-desktop.png)

![The drawer as a bottom sheet on a phone](../evidence/theme/theme-openmarket-drawer-narrow.png)

## The bottom dock

Below the chart: **Backtest**, **Optimizer** and **Results** tabs ([Backtesting](backtesting.md)). The dock starts collapsed below the chart: click a tab or the arrow to open it. Drag the handle to resize it.

With the OpenMarket theme the dock is as wide as the chart, so the side panel and the Pine editor keep the full height beside it, and its handle is the small bar at its top edge.

![The OpenMarket dock under the chart](../evidence/theme/theme-openmarket-dock-desktop.png)

## Small screens

At 900px and below the Pine editor is a dialog, dialogs fit phones and the layout shows one chart at a time. Below 600px the chart toolbar has a **Drawing tools** button ([Drawings](drawings.md)).

![Vost on a phone-sized screen](../evidence/responsive/responsive-360x740-desktop.png)

## What is saved where

The Vost server keeps your settings (the [Settings popup](#the-settings-popup) included), chart layout and named layouts, drawings, imported datasets, watchlists, the Pine compare page, and the alert sound and seen state in its data folder, next to price alerts, Pine libraries and recorded candles. They follow you to another browser or device and survive clearing site data, and Vost cannot start without its server: it then shows a page saying the server cannot be reached, with a Retry button. If saving fails while you work, a message says so and Vost keeps trying. The [strategy maker](strategy-maker.md)'s marked trades, find form and trained model are kept there too (its **Export** still saves them to a file). Pictures added to drawings are kept there too, in a `images/` folder. Data an older version kept in this browser is moved to the server once, at the first start, and the inbox says so (the strategy maker says so on its own page). See [Alerts](alerts.md), [Pine Script](pine.md) and [Data](data.md).
