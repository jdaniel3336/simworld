// Endurance test: runs one character for 10 simulated days (6000 ticks) with no human input, against a
// running server. Records whether it stays alive (no unhandled errors), whether it gets stuck, and what it does.
//   EVAL_SERVER=http://localhost:8787 node scripts/endurance.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/sim.js';
import { createAgent, shouldDecide, decide } from '../src/agent.js';

const SERVER = process.env.EVAL_SERVER || 'http://localhost:8787';
const DAYS = Number(process.env.ENDURANCE_DAYS) || 10;
const TICKS = DAYS * S.DAY_LENGTH;
const SEED = Number(process.env.EVAL_SEED) || 7;

const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => realFetch(String(url).startsWith('/') ? SERVER + url : url, opts);

async function main() {
  try { await realFetch(SERVER + '/version'); } catch {
    console.error(`No server at ${SERVER}. Start it with "node server.js" first.`); process.exit(1);
  }
  const sim = S.createSim(SEED);
  const agent = createAgent();
  const errors = [];
  let decisions = 0, offline = 0;
  let stillFor = 0, longestStill = 0, lastKey = '';
  const visited = new Set();
  const dayStats = [];
  let hungryTicks = 0, exhaustedTicks = 0;
  const started = Date.now();

  for (let t = 0; t < TICKS; t++) {
    try {
      S.step(sim);
    } catch (err) {
      errors.push({ tick: sim.tick, message: String(err.message || err) });
      break;
    }
    const c = sim.character;
    visited.add(`${c.x},${c.y}`);
    const key = `${c.x},${c.y}`;
    stillFor = key === lastKey && !c.focus && c.resting === 0 ? stillFor + 1 : 0;
    lastKey = key;
    longestStill = Math.max(longestStill, stillFor);
    if (c.needs.hunger >= 0.99) hungryTicks++;
    if (c.needs.energy < S.EXHAUSTED) exhaustedTicks++;
    if (sim.tick % S.DAY_LENGTH === 0) {
      dayStats.push({
        day: sim.tick / S.DAY_LENGTH, tick: sim.tick, needs: { ...c.needs }, tiles: visited.size,
        awarenessMilestones: sim.world.objects.reduce((n, o) => n + Object.values(o.awareness).filter((v) => v >= 0.25).length, 0),
        inbox: sim.inbox.length, log: sim.log.length,
      });
      console.log(`day ${sim.tick / S.DAY_LENGTH}: tiles ${visited.size}, decisions ${decisions}, offline ${offline}`);
    }
    if (shouldDecide(agent, sim)) {
      await decide(agent, sim);
      decisions++;
      if (sim.log.at(-1).offline) offline++;
    }
  }
  const summary = {
    days: DAYS, ticksRun: sim.tick, seconds: Math.round((Date.now() - started) / 1000),
    decisions, offlineDecisions: offline, errors,
    survivedWithoutError: errors.length === 0 && sim.tick >= TICKS,
    distinctTilesVisited: visited.size,
    longestStillTicks: longestStill,
    hungryShare: Number((hungryTicks / sim.tick).toFixed(3)),
    exhaustedShare: Number((exhaustedTicks / sim.tick).toFixed(3)),
    finalNeeds: sim.character.needs,
    inventory: sim.character.inventory,
    objectsWithMilestones: sim.world.objects.filter((o) => Object.values(o.awareness).some((v) => v >= 0.25)).map((o) => o.id),
    dayStats,
  };
  console.log(JSON.stringify({ ...summary, dayStats: undefined }, null, 2));
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'endurance.json'), JSON.stringify(summary, null, 2));
  console.log('saved eval/results/endurance.json');
}
main();
