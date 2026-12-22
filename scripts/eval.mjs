// Evaluation harness for the decision layer. Runs fixed starting scenarios through the same loop the page
// uses, against a running server, and reports how the AI behaves. Nothing here changes the simulation.
//   node scripts/eval.mjs                       (server on http://localhost:8787, needs `node server.js`)
//   EVAL_SERVER=http://localhost:8787 EVAL_DECISIONS=20 EVAL_LABEL=baseline node scripts/eval.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/sim.js';
import { createAgent, shouldDecide, decide } from '../src/agent.js';

const SERVER = process.env.EVAL_SERVER || 'http://localhost:8787';
const DECISIONS = Number(process.env.EVAL_DECISIONS) || 20;
const MAX_TICKS = 6000;
const SEED = Number(process.env.EVAL_SEED) || 7;
const LABEL = process.env.EVAL_LABEL || null;
const FAIL = /no route|blocked|avoided|not next|too far|nothing|refus|too tired|not carrying|not a|picked clean|no food|target not found|invalid|standing in the doorway/i;

// decide() asks the server with a relative URL, so point it at the server.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => realFetch(String(url).startsWith('/') ? SERVER + url : url, opts);

const scenarios = {
  cabin: (sim) => { /* default start: outside the cabin door */ },
  bush: (sim) => {
    const bush = sim.world.objects.find((o) => o.kind === 'berries');
    sim.character.x = bush.x; sim.character.y = bush.y - 1;
  },
  far: (sim) => { sim.character.x = 0; sim.character.y = 39; },
};

async function runScenario(name, setup) {
  const sim = S.createSim(SEED);
  setup(sim);
  const agent = createAgent();
  const started = Date.now();
  let decisions = 0;
  // Outcomes are recorded as actions run, after each decision. Keep every one once, as it appears.
  const seen = new WeakSet();
  const outcomes = [];
  const collect = () => {
    for (const o of sim.character.outcomes) if (!seen.has(o)) { seen.add(o); outcomes.push(o); }
  };
  while (decisions < DECISIONS && sim.tick < MAX_TICKS) {
    S.step(sim);
    collect();
    if (shouldDecide(agent, sim)) {
      await decide(agent, sim);
      decisions++;
      const entry = sim.log[sim.log.length - 1];
      entry.rawActions = countRaw(entry.raw);
    }
  }
  // Let the last actions finish so their outcomes are counted.
  for (let i = 0; i < 40; i++) { S.step(sim); collect(); }
  const entries = sim.log.slice(-decisions);
  const awareness = sim.world.objects.flatMap((o) => Object.values(o.awareness));
  return {
    scenario: name,
    decisions,
    ticks: sim.tick,
    seconds: Math.round((Date.now() - started) / 1000),
    offlineRate: share(entries, (e) => e.offline),
    invalidActionRate: ratio(entries.reduce((n, e) => n + (e.rawActions?.invalid ?? 0), 0),
      entries.reduce((n, e) => n + (e.rawActions?.total ?? 0), 0)),
    repeatRate: share(entries.slice(1), (e, i) => JSON.stringify(e.actions) === JSON.stringify(entries[i].actions)),
    messageRejectedRate: share(entries, (e) => !!e.messageRejected),
    actionSuccessRate: ratio(outcomes.filter((o) => !FAIL.test(o.result)).length, outcomes.length),
    distinctTiles: new Set(entries.map((e) => `${e.position.x},${e.position.y}`)).size,
    objectsStudiedToQuarter: awareness.filter((v) => v >= 0.25).length,
    hungryAtMax: share(entries, (e) => e.needs.hunger >= 0.99),
    exhaustedRate: share(entries, (e) => e.needs.energy < S.EXHAUSTED),
    finalNeeds: sim.character.needs,
  };
}

// Count how many raw actions the model returned and how many pass validation.
function countRaw(raw) {
  try {
    const data = JSON.parse(raw);
    const list = Array.isArray(data.actions) ? data.actions : [];
    return { total: list.length, invalid: list.filter((a) => !S.validateAction(a)).length };
  } catch {
    return { total: 0, invalid: 0 };
  }
}
const ratio = (a, b) => (b === 0 ? null : Number((a / b).toFixed(3)));
function share(list, pred) {
  if (list.length === 0) return null;
  return Number((list.filter((e, i) => pred(e, i)).length / list.length).toFixed(3));
}

async function main() {
  try {
    await realFetch(SERVER + '/version');
  } catch {
    console.error(`No server at ${SERVER}. Start it with "node server.js" first.`);
    process.exit(1);
  }
  const results = [];
  for (const [name, setup] of Object.entries(scenarios)) {
    console.log(`running ${name}...`);
    results.push(await runScenario(name, setup));
  }
  console.table(results.map(({ finalNeeds, ...r }) => r));
  if (LABEL) {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'results');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `${LABEL}.json`);
    writeFileSync(file, JSON.stringify({ label: LABEL, server: SERVER, seed: SEED, decisions: DECISIONS, results }, null, 2));
    console.log(`saved ${file}`);
  }
}

main();
