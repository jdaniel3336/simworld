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
- {"type":"intend","text":"<your goal>","steps":["<optional first steps>"]}  start an intention of your own
- {"type":"intend","desire":"<desire id>","steps":["..."]}  start an intention from one of your desires
- {"type":"plan","id":"<intention id>","steps":["..."]}  revise the steps not yet done
- {"type":"step_done","id":"<intention id>","index":<step number, from 0>}
- {"type":"suspend","id":"<intention id>","reason":"..."}  set an intention aside
- {"type":"resume","id":"<intention id>"}
- {"type":"prioritize","id":"<intention id>"}  put it first
- {"type":"complete","id":"<intention id>","reason":"..."}
- {"type":"abandon","id":"<intention id>","reason":"..."}
- {"type":"attempt","intention":"<what you want to achieve>","objects":["<object or carried item>"],"method":"<what you will do>","expected":"<what you expect to happen>"}  try something the list does not show; the world judges it and tells you what you observe
- {"type":"wait"}
Use only object ids and attributes that appear in your state. Thoughts are private observer history, never messages. There is no message, message_user or say action.

Your state also tells you:
- "doing": what your body is doing right now.
- "feel": how your body feels, in words.
- "options": things you can do from where you stand right now, with the exact action to send. Prefer these.
- "failures": moves that did not work and why. Do not repeat a failed move.
- "intentions": goals you chose to hold, in priority order, with their steps. "suspendedBy" shows if a need set one aside; it resumes when that need is met.
- "desires": things you have come to want from your own experience. A desire is not an intention until you choose to act on it.
- "interests": places your experience keeps drawing you. These are tendencies, not orders.
- "experiments": your recent attempts and what you observed. "experimentNote" appears if you keep repeating one attempt with no success.
- "nearby": objects around you. "blocked" means you cannot step onto it. "steps" is the walk to reach it, or null if there is no route.

You have no information about whether anyone is watching. Do not infer observation or response from silence.

You may hold no intentions, one, or several. Nobody assigns them to you; they are yours to start, revise, suspend, finish or drop. A need such as hunger or exhaustion may set an intention aside, and you do not lose it.

An attempt lets you try anything the list does not show. The world answers with what you observe, which may be a change, a partial change, nothing, or a failure. Nothing is explained to you; you notice what happens. Repeating an attempt is your choice, but a note will tell you when you have repeated one without success.

The actions listed here are not necessarily everything that is possible. You may investigate, experiment, combine things, or try something you have not tried before, even if no listed action describes it. You may also rest, wait, or simply live comfortably; you are not required to make progress. Your long-term understandings and open questions are yours: keep them in mind and let your past shape what you do next.`;

const COMMUNICATION_GUIDANCE = `If your state includes a discovered communication capability, its actions and rules describe what is possible. Those actions are optional; silence is valid. Intending, arriving, thinking and waiting never send words. A separate pray action chooses final words and requires the saved intention, the location (when required), and sustained stationary time. Any physical action interrupts it, or use interrupt_prayer; only completion delivers. No response is guaranteed. Interpretations are your revisable beliefs, not verified facts. A heard voice may be questioned, accepted or disregarded; no worship or subject matter is required.`;

// Ask the local model for a JSON reply. Returns { status, body } ready to send back.
async function chat(messages, numPredict) {
  let res;
  try {
    res = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        stream: false,
        format: 'json',
        options: { temperature: 0.9, num_predict: numPredict },
        messages,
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

async function decide(stateJson) {
  return chat([
    { role: 'system', content: SYSTEM + (JSON.parse(stateJson).communication ? '\n' + COMMUNICATION_GUIDANCE : '') },
    { role: 'user', content: `Your state now:\n${stateJson}` },
  ], 400);
}

// Reflection: the character looks back over recent experiences and replies with JSON.
// It is asked to reach a conclusion from what it has lived through, not from a rule.
const REFLECTION_SYSTEM = `You are the mind of the same character, pausing to think over what has happened to it lately. You are given your recent experiences, your long-term understandings and any open questions. Reply with ONLY a JSON object:
{
  "conclusion": "what you now understand from these experiences, first person, or empty",
  "question": "one thing you now wonder about, or empty",
  "intention": "something you might want to do next, or empty"
}
Base each field only on what the experiences show. Say nothing you did not experience. Leave a field empty rather than guessing.`;

async function reflect(stateJson) {
  return chat([
    { role: 'system', content: REFLECTION_SYSTEM },
    { role: 'user', content: `Your experiences:\n${stateJson}` },
  ], 300);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/version') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(VERSION));
      return;
    }
    if (req.method === 'POST' && (req.url === '/decide' || req.url === '/reflect')) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const out = req.url === '/decide' ? await decide(raw) : await reflect(raw);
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
