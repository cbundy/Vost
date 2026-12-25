// Runs a real backtest through /api/mcp of the running server, with the access token, and checks that it has
// metrics and that a request without the token is not offered the action.
// Usage: VOST_MCP_TOKEN=<the server's> node scripts/mcp-smoke.mjs [baseUrl] (default http://localhost:8787)
const base = process.argv[2] ?? 'http://localhost:8787';
const token = process.env.VOST_MCP_TOKEN;

function fail(why) {
  console.error(`mcp smoke failed: ${why}`);
  process.exit(1);
}
if (!token) fail('set VOST_MCP_TOKEN to the token the server was started with');

async function rpc(method, params, headers = { authorization: `Bearer ${token}` }) {
  const res = await fetch(`${base}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(60_000) });
  if (res.status !== 200) fail(`${method} answered ${res.status}: ${await res.text()}`);
  const reply = await res.json();
  if (reply.error) fail(`${method}: ${reply.error.message}`);
  return reply.result;
}

async function tool(name, args) {
  const out = await rpc('tools/call', { name, arguments: args });
  if (out.isError) fail(`${name}: ${out.content[0].text}`);
  return JSON.parse(out.content[0].text);
}

const open = await rpc('tools/list', {}, {});
if (open.tools.some((t) => t.name === 'run_backtest')) fail('run_backtest is listed without the token');

let out = await tool('run_backtest', { provider: 'binance', symbol: 'BTCUSDT', timeframe: '1h', bars: 300, strategyId: 'sma_cross' });
const deadline = Date.now() + 60_000;
while (out.job?.state === 'queued' || out.job?.state === 'running' || out.state === 'queued' || out.state === 'running') {
  if (Date.now() > deadline) fail('the job is still not done');
  await new Promise((r) => setTimeout(r, 500));
  out = await tool('get_job', { id: out.job?.id ?? out.id });
}
if (!out.result?.result?.metrics) fail(`no metrics: ${JSON.stringify(out).slice(0, 500)}`);
console.log('mcp smoke ok');
