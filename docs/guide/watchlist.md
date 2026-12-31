# Watchlist

Open **Watchlist** with the **Watchlist** button or from the **Panels** menu in the chart toolbar (see [The side panel](getting-started.md#the-side-panel)).

![The watchlist with quotes](../evidence/watchlist/watchlist-quotes-desktop.png)

## Lists, sections and tags

- The menu at the top picks the active list. The buttons beside it create a **New list**, **Rename list**, **Duplicate list** and **Delete list**.
- **Add current symbol** puts the chart's symbol in the list. **Add section** groups rows under a heading, which you can rename or remove.
- Click a section's name to collapse or expand it. Drag rows and sections to reorder them.
- Right-click a row for **Edit tags / note**, **Move to** another section and **Remove**. Tags show as coloured dots on the row; **Filter by tag** narrows the list.
- Click a row to load that symbol on the active chart.

![A list with a section](../evidence/watchlist/watchlist-with-section-desktop.png)

## Quotes and the symbol card

Rows show the last price and change (**Last** and **Chg**) from their own data source. The card for the selected symbol is pinned to the bottom of the panel and shows more detail while the list scrolls.

![The pinned symbol card](../evidence/watchlist/watchlist-pinned-card-desktop.png)

## Symbol search

The search box in the top bar finds symbols across markets. It shows the chart's symbol by its [prefixed name](data.md#symbol-prefixes), as do the watchlist rows. Click it to open the search panel, or just start typing on the chart: a letter or digit pressed while no text field, menu or dialog has the keyboard opens the panel with what you typed.

![The search panel opened by typing on the chart](../evidence/markets-search/markets-search-typed-desktop.png)

![The search panel](../evidence/markets-search/markets-search-all-desktop.png)

- Before you type, the panel lists popular symbols across markets, then the current provider's full list when it has one.
- The tabs (All, Equities, Futures, Crypto, Forex, Commodities, Indices) narrow the list by asset class. A tab shows only when the list has something for it.
- **Browse** narrows the list to stocks, futures (including perpetuals) or one exchange.
- Each row shows the symbol, its name and class, a price line, the price and the day's change. The change covers the last 24 hourly bars.
- Type a prefixed symbol, such as `XETR:SAP` or `BINANCE:BTCUSDT.P`, and press Enter to open it at once.
- Type a name or ticker to search the current provider, Yahoo Finance and Binance. Results are grouped by market, the current provider's first. Picking one switches the chart to its provider.
- An unknown prefix shows **Unknown market** above the current provider's own results, and Enter loads the text as that provider's symbol.
- The star on a row adds it to the watchlist under its own provider.

### Venues

The right-hand pane lists where the highlighted coin trades, spot and perpetual, one row per exchange. Click a row to open it on the chart. For other markets it shows the symbol itself. The arrow at the end of a coin's row chooses that coin; on a narrow screen this is how you reach its venues.

![The venues of a coin](../evidence/markets-search/markets-search-venues-desktop.png)

On a narrow screen the panel is one column, and the venues take the list's place.

![The venues on a narrow screen](../evidence/markets-search/markets-search-venues-narrow.png)

### Keys

Typing a letter or digit on the chart opens the panel. Up and Down move through the list, Enter opens and Esc closes. With the cursor at the end of the box, Right moves into the venues and Left moves back.

![Results for a name, grouped by market](../evidence/markets-search/markets-search-grouped-desktop.png)

![An unknown prefix](../evidence/markets-search/markets-search-unknown-desktop.png)

![The watchlist with prefixed names](../evidence/markets-search/markets-search-watchlist-desktop.png)

## Import and export

**Export list as JSON** and **Import list from JSON** move a list between Vost servers or back it up.

## Where it is saved

Saved on the server, in its data folder, with your other settings.

A change made in another tab, or by an AI app through [MCP](mcp.md#actions), shows at once, with no reload. The last save wins: an edit you make in the same moment replaces the other change.

![A symbol added by an AI app](../evidence/watchlist/watchlist-added-by-mcp-desktop.png)
