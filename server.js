// Tiny local server: serves the page and forwards decision requests to a local Ollama model.
// Nothing leaves this machine.
//   ollama serve                                  (in another terminal, once)
//   node server.js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 8787;

// Version: commit count on the checked-out branch plus the short hash. Merges to main add
// commits, so this goes up with each merge. Read once at startup; null if git is unavailable.
function readVersion() {
  const git = (...args) => execFileSync('git', ['-C', __dirname, ...args], { encoding: 'utf8' }).trim();
  try {
    return { version: Number(git('rev-list', '--count', 'HEAD')), commit: git('rev-parse', '--short', 'HEAD') };
  } catch {
    return { version: null, commit: null };
  }
}
const VERSION = readVersion();
const OLLAMA = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODEL = process.env.OLLAMA_MODEL || 'hf.co/Qwen/Qwen2.5-3B-Instruct-GGUF:Q4_K_M';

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
  "actions": [ zero or more action objects ]
}
Each action is an object (never a plain string). Allowed actions:
- {"type":"move","target":"<object id>"}  walk next to an object
- {"type":"move","x":<int>,"y":<int>}      walk to a tile
- {"type":"focus","target":"<object id>","attr":"<attribute>","ticks":<1-60>}  study something
- {"type":"rest","ticks":<1-60>}
- {"type":"eat","target":"<berry bush id>"}  pick a berry from a bush next to you (hunger falls)
- {"type":"pick","target":"<item id>"}  pick up a loose item next to you
- {"type":"drop","item":"<item name you carry>"}  put a carried item down where you stand
- {"type":"door","open":true|false}  open or close the cabin door when you are near the cabin
- {"type":"think","text":"..."}
- {"type":"wait"}
Use only object ids and attributes that appear in your state. Thoughts are private observer history, never messages. There is no message, message_user or say action.

Your state also tells you:
- "doing": what your body is doing right now.
- "feel": how your body feels, in words.
- "options": things you can do from where you stand right now, with the exact action to send. Prefer these.
- "failures": moves that did not work and why. Do not repeat a failed move.
- "nearby": objects around you. "blocked" means you cannot step onto it. "steps" is the walk to reach it, or null if there is no route.

You have no information about whether anyone is watching. Do not infer observation or response from silence.`;

const COMMUNICATION_GUIDANCE = `If your state includes a discovered communication capability, its actions and rules describe what is possible. Those actions are optional; silence is valid. Intending, arriving, thinking and waiting never send words. A separate pray action chooses final words and requires the saved intention, the location (when required), and sustained stationary time. Any physical action interrupts it, or use interrupt_prayer; only completion delivers. No response is guaranteed. Interpretations are your revisable beliefs, not verified facts. A heard voice may be questioned, accepted or disregarded; no worship or subject matter is required.`;

async function decide(stateJson) {
  let res;
  try {
    res = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        format: 'json',
        options: { temperature: 0.9, num_predict: 400 },
        messages: [
          { role: 'system', content: SYSTEM + (JSON.parse(stateJson).communication ? '\n' + COMMUNICATION_GUIDANCE : '') },
          { role: 'user', content: `Your state now:\n${stateJson}` },
        ],
      }),
    });
  } catch {
    return { status: 503, body: { error: `Ollama is not reachable at ${OLLAMA}. Run "ollama serve".` } };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { status: 502, body: { error: data?.error ?? `Ollama HTTP ${res.status}` } };
  const text = data?.message?.content ?? '';
  try {
    return { status: 200, body: { ...JSON.parse(text), raw: text } };
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return { status: 200, body: { ...JSON.parse(match[0]), raw: text } };
      } catch { /* fall through */ }
    }
    return { status: 502, body: { error: 'model reply was not valid JSON' } };
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/version') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(VERSION));
      return;
    }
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
  console.log(`Simulation running at http://localhost:${PORT}  (local model: ${MODEL} via ${OLLAMA})`);
});
