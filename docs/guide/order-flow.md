# Order flow

Order flow is the trades of a market as they happen, each marked as a buy or a sell by whoever crossed the spread, and its order book: the resting buy and sell orders at each price. The Vost server reads both from the exchange and streams them to your browser. No key or setting is needed.

No screen shows this data yet: the views that draw it are being added, and each gets its section here.

## Which markets have order flow

| Provider | Order flow |
|---|---|
| Binance | yes |
| Binance Perps | yes |
| Bybit | yes |
| Bybit Perps | yes |
| Coinbase | yes |
| OKX | yes |
| OKX Perps | yes |
| Kraken | yes |
| Gate | yes |
| MEXC | yes |
| Hyperliquid Perps | yes, 20 price levels a side |
| Hyperliquid Spot | yes, 20 price levels a side |
| Yahoo Finance, China and Hong Kong, CSV datasets and the demo data | no |

Trade and order sizes are in the base coin, on OKX Perps too (the exchange counts contracts; Vost converts them).

Two exchanges are slower than the rest:

- **Gate** hands out its full order book from a copy up to about a minute old, so the book can take that long to appear, and to come back after an interruption. Trades stream straight away.
- **Hyperliquid** sends its 20-level book only every few seconds, sometimes every 20 seconds, so the book lags behind its trades.

## "No order flow for this market"

This message means Vost has no trade and order book feed for the market's provider. It is not a fault and trying again will not change it. The chart and its [live candles](charts.md) work as usual. To see order flow, chart the market on one of the providers above.

## After an interruption

If the connection to the exchange drops, or an order book update goes missing, Vost fetches the whole book afresh rather than carry on from a book with holes in it. That takes a few seconds. Trades made while the connection was down are not filled in.
