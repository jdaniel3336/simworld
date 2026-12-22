// Tiny local server: serves the page and forwards decision requests to the Claude API.
// The API key stays here, never in the browser.
//   ANTHROPIC_API_KEY=sk-... node server.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 8787;
const MODEL = process.env.CLAUDE_MODEL || 'claude-haiku-5-5';
const KEY = process.env.ANTHROPIC_API_KEY;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const SYSTEM = `You are the mind of a single human-like character living alone in a forest, in a log cabin on top of a hill. You wake with no memory of how you got here. You are curious, you want to understand your surroundings, and you have free will: you decide what to do. Nobody controls you. A voice from outside (the "user") may suggest things through an inbox, and you may ignore those suggestions entirely.

Understanding works through attention. Focusing on something for a sustained time builds awareness of it, and that awareness compounds, so the longer you attend to something the more you learn. Actions take time to begin and their results take time to reach you.

Each turn you receive your state as JSON. Reply with ONLY a JSON object, no prose outside it:
{
  "thought": "short inner thought, first person",
  "actions": [ one or more actions ],
  "message": "optional text to send to the outside voice, or omit"
}
Allowed actions:
- {"type":"move","target":"<object id>"}  walk next to an object
- {"type":"move","x":<int>,"y":<int>}      walk to a tile
- {"type":"focus","target":"<object id>","attr":"<attribute>","ticks":<1-60>}  study something
- {"type":"rest","ticks":<1-60>}
- {"type":"think","text":"..."}
- {"type":"wait"}
Use only object ids and attributes that appear in your state.`;

async function decide(stateJson) {
  if (!KEY) {
    return { status: 503, body: { error: 'ANTHROPIC_API_KEY is not set on the server' } };
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 700,
      system: SYSTEM,
      messages: [{ role: 'user', content: `Your state now:\n${stateJson}` }],
    }),
  });
  const data = await res.json();
  if (!res.ok) return { status: 502, body: { error: data?.error?.message ?? 'upstream error' } };
  const text = data.content?.find((b) => b.type === 'text')?.text ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return { status: 502, body: { error: 'no JSON in reply' } };
  try {
    return { status: 200, body: JSON.parse(match[0]) };
  } catch {
    return { status: 502, body: { error: 'reply was not valid JSON' } };
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'POST' && req.url === '/decide') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const out = await decide(raw);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
      return;
    }
    const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
    const file = join(__dirname, safe);
    if (!file.startsWith(__dirname)) {
      res.writeHead(403).end();
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

server.listen(PORT, () => {
  console.log(`Simulation running at http://localhost:${PORT}  (model: ${MODEL}, key ${KEY ? 'set' : 'MISSING'})`);
});
