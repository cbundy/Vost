# Layouts

Vost can show 1 to 16 charts at once in 56 arrangements.

![Four charts in a 2 by 2 layout](../evidence/layouts/layouts-grid-2x2-desktop.png)

## Arrangements

The **Select layout** button in the chart toolbar opens the layout menu, which scrolls when it is taller than the window:

- **Splits**: every arrangement, grouped by chart count.
- **Trinity**: three columns, or three columns by two rows.
- **Custom**: a 4 by 4 grid. Point at a cell (or reach it with the keyboard) to light the block from the top-left, and click to get that many columns and rows.
- **Sync**: the [sync switches](#sync-in-layout).
- **Look**: [Standard or Clean, and Copy indicators](#look).

Going to more charts copies the active chart's market, timeframe and bars into the new ones; going to fewer keeps the first ones and stops the rest.

![The layout picker](../evidence/layouts/layouts-picker-desktop.png)

![Choosing a 3 by 2 grid under Custom](../evidence/layouts/layouts-custom-hover-desktop.png)

## Active chart

Click a chart to make it active: it gets an accent outline. The top bar, the dock, the Pine pane and the watchlist act on the active chart. The Undo and Redo buttons (in the footer in OpenMarket, in the top bar in Flat) and the drawing shortcuts (Escape, undo, redo, Delete) also act only on the active chart ([Drawings](drawings.md)).

## Dividers

Drag a divider between charts to resize them. Double-click it to reset to even sizes. Sizes are saved with the layout.

![Dividers dragged](../evidence/layouts/layouts-dragged-desktop.png)

## Narrow screens

On narrow screens only the active chart shows, with a switcher: the position ("2 / 4"), previous and next buttons, and a menu listing the charts by market and timeframe.

![The narrow screen chart switcher](../evidence/layouts/layouts-switcher-narrow.png)

## Sync in layout

Six switches at the bottom of the layout picker: **Symbol**, **Interval**, **Crosshair**, **Time**, **Price scale** and **Date range**. With one on, a change on one chart follows on every other chart. Crosshair is on by default, the others off. A chart whose provider does not serve a synced interval keeps its own, with a toast naming it.

**Price scale** carries the [scale mode](charts.md#price-scale) (linear, logarithmic, percent, indexed) to every chart. It also carries the price range: drag, scroll or double-click a price scale, or press its **A** button, and the other charts showing the same symbol in the same mode follow. Charts of other symbols keep their own range.

![Two charts of one market sharing a logarithmic price scale](../evidence/layouts/layouts-price-scale-sync-desktop.png)

![The Sync in layout switches](../evidence/layouts/layouts-sync-picker-desktop.png)

## Look

Under Sync, pick how much each chart shows. The choice is saved with the layout.

- **Standard**: every chart with its symbol line, indicator legend, price scale buttons and toolbar.
- **Clean**: with two or more charts side by side, each chart drops those and keeps the plot, the price and time scales, the last price, drawings, the range bar and the quick-trade buttons. With one chart, and on narrow screens, Clean looks like Standard.

![The Look choice in the layout picker](../evidence/layouts/layouts-look-picker-desktop.png)

![Two charts in Standard](../evidence/layouts/layouts-look-standard-desktop.png)

![The same two charts in Clean](../evidence/layouts/layouts-look-clean-desktop.png)

**Copy indicators to other splits** gives every other chart a copy of the active chart's indicators, with all their settings, in place of the ones it had. Pine indicators run on each chart's own bars. It needs two or more charts.

![The RSI added on the first chart, copied to the second](../evidence/layouts/layouts-copy-indicators-desktop.png)

## Named layouts

The layouts you have open sit as tabs in the top row, beside the logo. The button before them (**Layouts**) opens a menu; on a phone there are no tabs and that button carries the current layout's name. From the top:

- **Search layouts**: type part of a name to list the matching layouts at the bottom of the menu; Enter opens the first.
- **Open tabs**: every open tab in order, with its active chart's market and timeframe, the one on screen marked; click one to switch.
- **New layout**: one chart on the active chart's market, under a name you give.
- **Save as template**: keeps the layout on screen as a [template](#layout-templates).
- **Open layout...**, also the `.` key (outside a text field): a searchable list where you can also delete layouts.
- **Templates**: the [Templates dialog](#layout-templates).
- **Save layout**: Ctrl+S, or Cmd+S on a Mac (the browser's save dialog does not open).
- **Autosave**: on by default. With it off, a dot after the name (on the selected tab) marks unsaved changes, and switching layouts asks **Save**, **Don't save** or **Cancel**.
- **Make a copy**, **Rename** and **Download chart data**.
- Up to 5 **Recently used** layouts.

![The layout menu](../evidence/layouts/layouts-menu-desktop.png)

![The Open layout dialog](../evidence/layouts/layouts-open-dialog-desktop.png)

### Tabs

- Click a tab to switch to its layout; double-click it to rename the layout.
- Switching tabs keeps each tab's charts, view and data as you left them until you reload the page. A tab away from the screen pauses its live feed and replay, and catches up on the missed bars when you return.
- **+** opens a new tab after the current one: a layout named "Unnamed" with one chart on the active chart's market.
- The **x** on a tab, or a middle click, closes the tab only. The layout stays saved: find it again under **Open layout...** or **Recently used**. The last tab cannot be closed.
- Opening a layout any other way adds its tab; deleting a layout removes it.
- With a tab focused, Left and Right move between tabs, Enter or Space selects one and Delete closes it.
- When the tabs outgrow the row, scroll them with the mouse wheel; the selected tab stays in view.

The open tabs and their order are saved with your layouts.

![Three layout tabs, the selected one with unsaved changes](../evidence/layouts/layouts-tabs-desktop.png)

![The layout menu listing the open tabs](../evidence/layouts/layouts-tabs-menu-desktop.png)

## Layout templates

A template is a layout you start new layouts from: its arrangement, each chart's market, timeframe and indicators, the sizes, the sync switches and the look. Drawings are not part of it. **Save as template** in the layout menu asks for a name and keeps the layout as it is on screen.

**Templates** in the same menu opens the dialog:

- **My layouts**: your saved layouts, each with **Open**.
- **Favorite templates**: the templates you starred.
- **Made by you**: every template. Star, rename or delete one from its row (delete asks first).

The search field filters the section shown. **Use** on a template creates a new layout named after the template and switches to it; your other layouts and the template stay as they were. Later changes to the new layout do not change the template.

![The Templates dialog](../evidence/layouts/layouts-templates-desktop.png)

## Download chart data

From the layout menu, download the active chart's bars or every chart's as `<symbol>_<timeframe>.csv` files.

## Where layouts are saved

On the server: the working layout and the named layouts are saved in its data folder, so another browser or device sees them and clearing site data does not remove them. Templates are saved there too. Layouts have no export yet; use Download chart data if you need the bars.
