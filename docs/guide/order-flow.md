# Order flow

Order flow is the trades of a market as they happen, each marked as a buy or a sell by whoever crossed the spread, and its order book: the resting buy and sell orders at each price. The Vost server reads both from the exchange and streams them to your browser. No key or setting is needed.

No screen shows this data yet: the views that draw it are being added, and each gets its section here.

## Which markets have order flow

| Provider | Order flow |
|---|---|
| Binance | yes |
| Binance Perps | yes |
| Coinbase | yes |
| Every other provider, CSV datasets and the demo data | no |

## "No order flow for this market"

This message means Vost has no trade and order book feed for the market's provider. It is not a fault and trying again will not change it. The chart and its [live candles](charts.md) work as usual. To see order flow, chart the market on one of the providers above.

## After an interruption

If the connection to the exchange drops, or an order book update goes missing, Vost fetches the whole book afresh rather than carry on from a book with holes in it. That takes a few seconds. Trades made while the connection was down are not filled in.
