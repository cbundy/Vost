/**
 * A fake OpenAI-compatible model server (`VOST_LLM_URL=<upstream>/http/model.local/v1`): two models and a streamed
 * chat completion scripted from the last message. A question gets one `get_history` call, then text with a Pine
 * block; a message about an alert gets one `create_alert` call, then text that says what came of it. The calls
 * name Binance BTCUSDT: the server's tools cannot read the browser's demo market.
 */
export const MODEL_HOST = 'model.local';
export const MODELS = ['llama3.1:8b', 'qwen2.5-coder:7b'];

export const FAKE_PINE = `//@version=6
indicator("Trend ribbon", overlay=true)
fast = ta.ema(close, 12)
slow = ta.ema(close, 26)
plot(fast, "Fast EMA", color=color.teal)
plot(slow, "Slow EMA", color=color.orange)`;

interface Message {
  role: string;
  content?: string;
}

export interface FakeModelReply {
  status: number;
  type: string;
  body: string;
}

const json = (status: number, body: unknown): FakeModelReply => ({ status, type: 'application/json; charset=utf-8', body: JSON.stringify(body) });

/** An SSE chat completion: the text in small pieces, or one tool call. */
function completion(text: string, call?: { name: string; args: unknown }): FakeModelReply {
  const deltas: unknown[] = (text.match(/[\s\S]{1,12}/g) ?? []).map((content) => ({ content }));
  if (call) deltas.push({ tool_calls: [{ index: 0, id: `call_${call.name}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }] });
  const chunks = [
    ...deltas.map((delta) => ({ choices: [{ index: 0, delta }] })),
    { choices: [{ index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' }] },
  ];
  return { status: 200, type: 'text/event-stream', body: `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n` };
}

function chat(body: string): FakeModelReply {
  const { messages } = JSON.parse(body) as { messages: Message[] };
  const last = messages[messages.length - 1];
  const asked = messages.filter((m) => m.role === 'user').at(-1)?.content ?? '';
  const alert = /alert/i.test(asked);
  if (last.role !== 'tool') {
    return alert
      ? completion('I can set that alert for you.', { name: 'create_alert', args: { provider: 'binance', symbol: 'BTCUSDT', condition: 'crossing-up', level: 65000, note: 'Breakout' } })
      : completion('Let me look at the recent bars.\n', { name: 'get_history', args: { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1d', bars: 60 } });
  }
  if (alert) {
    const result = last.content ?? '';
    if (/declined/i.test(result)) return completion('Understood, I will not create the alert.');
    // A tool result that is not the alert is an error message: say so, so a capture cannot pass on a call that failed.
    return completion(result.startsWith('{"alert"') ? 'Done. The alert is set: it fires when BTCUSDT crosses above 65000.' : `The alert was not set: ${result}`);
  }
  return completion(`I read the last 60 daily bars. A ribbon of two moving averages shows the trend:\n\n\`\`\`pine\n${FAKE_PINE}\n\`\`\`\n\nOpen it in the editor, read it, then add it to the chart.`);
}

export function modelReply(method: string, path: string, body: string): FakeModelReply {
  if (method === 'GET' && path === '/v1/models') return json(200, { object: 'list', data: MODELS.map((id) => ({ id, object: 'model' })) });
  if (method === 'POST' && path === '/v1/chat/completions') return chat(body);
  return json(404, { error: `the fake model has no ${method} ${path}` });
}
