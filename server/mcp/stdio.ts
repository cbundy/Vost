/**
 * The stdio bridge, for apps that only start a command: `node server/mcp/stdio.ts`. Each JSON-RPC line on
 * stdin is posted to a running Vost (`VOST_URL`, default http://localhost:8787) and the reply written to
 * stdout, one per line. Everything else goes to stderr. Node built-ins only.
 *
 * With `VOST_MCP_TOKEN` (a secret) in its environment it is sent as the bearer token, which the action tools need.
 */
const endpoint = `${(process.env.VOST_URL?.trim() || 'http://localhost:8787').replace(/\/+$/, '')}/api/mcp`;

const log = (line: string): void => void process.stderr.write(`[vost-mcp] ${line}\n`);
const write = (message: unknown): void => void process.stdout.write(`${JSON.stringify(message)}\n`);

const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const token = process.env.VOST_MCP_TOKEN?.trim();
// `fetch` quotes a header it refuses in its error, so a token it would refuse is never put in one.
if (token && /^[\x20-\x7e]+$/.test(token)) headers.authorization = `Bearer ${token}`;
else if (token) log('VOST_MCP_TOKEN has characters that cannot be sent; going on without it');

/** The id to answer with when the server cannot: undefined for a notification, a response or an unreadable line. */
function requestId(line: string): string | number | undefined {
  try {
    const m = JSON.parse(line) as { id?: unknown; method?: unknown } | null;
    return typeof m?.method === 'string' && (typeof m.id === 'string' || typeof m.id === 'number') ? m.id : undefined;
  } catch {
    return undefined;
  }
}

async function forward(line: string): Promise<void> {
  const fail = (message: string): void => {
    log(message);
    const id = requestId(line);
    if (id !== undefined) write({ jsonrpc: '2.0', id, error: { code: -32000, message } });
  };
  let status: number;
  let body: string;
  try {
    const res = await fetch(endpoint, { method: 'POST', headers, body: line });
    status = res.status;
    body = await res.text();
  } catch (err) {
    const cause = err instanceof Error && err.cause instanceof Error ? err.cause.message : String(err);
    return fail(`Cannot reach Vost at ${endpoint}: ${cause}`);
  }
  if (status === 202) return;
  try {
    const reply = JSON.parse(body) as { jsonrpc?: unknown };
    if (reply.jsonrpc === '2.0') return write(reply);
  } catch {
    /* not JSON: reported below */
  }
  fail(`Vost at ${endpoint} answered HTTP ${status}: ${body.slice(0, 200)}`);
}

let buffered = '';
const send = (line: string): void => {
  if (line.trim()) void forward(line.trim());
};
process.stdin.setEncoding('utf8');
// Split on newlines only: `readline` would also split on U+2028 inside a JSON string.
process.stdin.on('data', (chunk: string) => {
  const lines = (buffered + chunk).split('\n');
  buffered = lines.pop()!;
  lines.forEach(send);
});
process.stdin.on('end', () => send(buffered));
