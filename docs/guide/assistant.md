# Assistant

The Assistant is a chat in the side panel with a model that runs on your computer or on a server you choose. It knows which chart you are on, can look up prices, alerts and jobs, asks before it changes anything, and can draft Pine Script for you to open in the editor.

It is off until you connect a model server.

## Set up a model

Vost works with any server that speaks the OpenAI API, such as [Ollama](https://ollama.com), LM Studio or llama.cpp. Use a model that supports tool calling.

1. Start the model server and download a model. With Ollama: `ollama pull llama3.1`.
2. Start Vost with `VOST_LLM_URL` set to the server's base URL, including `/v1`. For Ollama on the same computer that is `http://localhost:11434/v1`. Inside Docker, `localhost` is the container itself, so use an address the container can reach.
3. Open the Assistant and press **Check again** if it was already open.

`VOST_LLM_MODEL` sets the default model and `VOST_LLM_API_KEY` sends a key to a server that needs one. See the [deployment environment variables](../DEPLOYMENT.md#environment-variables).

Without a model server the panel says how to set one up.

![The Assistant panel before a model server is set](../evidence/assistant/assistant-setup-desktop.png)

## Ask about your chart

Open it with the **Assistant** button among the side panel sections (or from the **Panels** menu in the chart toolbar). See [the side panel](getting-started.md#the-side-panel).

- Pick a model at the top. Vost remembers your choice.
- Type a question and press **Enter**. **Shift+Enter** adds a line.
- The answer appears as it is written. **Stop** ends it and keeps what has arrived.
- A small line for each tool shows its name, whether it worked and what came back (hover it for the whole text).
- **New chat** clears the conversation. It also stays when you close the panel or switch sections, and is lost when you reload the page.

Each message tells the model the active chart's data provider, symbol, timeframe, visible time range and indicator names. The tools are those of the [MCP server](mcp.md#the-tools). They read market data from Vost's providers and cannot see the built-in Demo market or your CSV files.

![An answer with a tool line and drafted Pine code](../evidence/assistant/assistant-answer-desktop.png)

On a narrow screen the panel opens as a drawer.

![The Assistant on a phone](../evidence/assistant/assistant-answer-narrow.png)

## Approve an action

Running a backtest, creating, changing or deleting an alert, editing a watchlist and placing, changing, cancelling or closing [paper orders](mcp.md#paper-orders-and-the-daily-agent-limit) wait for you. Its paper orders count against the daily agent limit. A card shows what the model wants to run and with which values. Press **Approve** or **Decline**. A card that deletes or cancels something, or closes a position, is marked as destructive. A card waits for 5 minutes. No access token is needed here.

![A card asking to create an alert](../evidence/assistant/assistant-confirm-desktop.png)

## Use drafted Pine code

Pine code in an answer has two buttons. **Copy** copies it. **Open in Pine editor** adds a Pine indicator to the chart and puts the code in the [Pine editor](pine.md) without running it. Read it, then press **Add to chart**. Until then the new indicator runs the editor's starting script.

![Drafted code in the Pine editor, not yet applied](../evidence/assistant/assistant-pine-draft-desktop.png)

## Where your data goes

The browser talks only to your Vost server. Vost sends your messages, the chart context and tool results (price history, alerts, watchlists, the Paper account) to the model server you set. With a model server on another machine or in the cloud, they leave your computer.
