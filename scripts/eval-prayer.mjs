// Paired autonomous observation. No policy instructs discovery, travel or prayer.
import { writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createSim, step, DAY_LENGTH, sendCreatorReply, messageKey } from '../src/sim.js';
import { createAgent, shouldDecide, decide } from '../src/agent.js';

const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const days = Number(option('--days', 7));
const seed = Number(option('--seed', 7));
const mode = option('--mode', 'live');
const base = option('--url', 'http://localhost:8788');
const output = option('--output', 'prayer-evaluation.json');
if (!Number.isInteger(days) || days < 7 || !Number.isInteger(seed) || !['live', 'offline'].includes(mode)) throw new Error('Use >=7 integer days, an integer seed, and live or offline mode');
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const started = Date.now();
const arms = [false, true].map((replies) => ({ replies, sim: createSim(seed), agent: createAgent(), decisions: [] }));
let modelRequests = 0;
function summarize({ replies, sim, decisions }) {
  const events = sim.communication.events;
  const completed = events.filter((e) => e.type === 'completed');
  const words = completed.map((e) => messageKey(e.text));
  return { replies, seed, ticks: sim.tick, days: sim.tick / DAY_LENGTH, decisions: decisions.length,
    modelDecisions: decisions.filter((d) => !d.offline).length, fallbackDecisions: decisions.filter((d) => d.offline).length,
    seenLandmark: sim.communication.seen, discoveredCommunication: sim.communication.discovery,
    visits: events.filter((e) => e.type === 'visit').length,
    completed: completed.length, abandoned: events.filter((e) => e.type === 'abandoned').length,
    duplicateDeliveries: words.length - new Set(words).size,
    repeatedAttempts: events.filter((e) => e.type === 'rejected' && e.reason.includes('already been delivered')).length,
    perceivedReplies: events.filter((e) => e.type === 'reply_perceived').length,
    inProgressAtEnd: !!sim.communication.prayer,
    contentContext: completed.map(({ text, intention, experiences, outcomes, tick }) => ({ tick, text, intention, experiences, outcomes })),
    events, decisionLog: decisions };
}
async function checkpoint(complete = false) {
  const results = arms.map(summarize);
  await writeFile(output, JSON.stringify({ mode, requestedDays: days, seed, commit, complete,
    elapsedSeconds: Math.round((Date.now() - started) / 1000), modelRequests,
    replyPolicy: 'automatic fixed acknowledgement after completion, with normal perception delay',
    method: 'Same seed and initial state. Identical snapshots at the same tick share one model reply; diverging snapshots request independently. Simulation awaits decisions.',
    limitations: 'One seed and stochastic model; content context is recorded for interpretation, not a claim of causal relevance. No prayer is valid; without prayer, response effects are untested.', results }, null, 2));
  console.log(JSON.stringify(results.map(({ decisionLog, events, contentContext, ...summary }) => summary)));
}
for (let tick = 0; tick < days * DAY_LENGTH; tick++) {
  // Couple sampling only while the complete perceived states are identical. This
  // avoids mistaking independent model randomness for an effect of creator replies.
  const requests = new Map();
  const request = async (path, init) => {
    if (mode === 'offline') throw new Error('explicit offline evaluation');
    if (!requests.has(init.body)) {
      modelRequests++;
      requests.set(init.body, fetch(new URL(path, base), { ...init, signal: AbortSignal.timeout(30000) }));
    }
    return (await requests.get(init.body)).clone();
  };
  await Promise.all(arms.map(async (arm) => {
    step(arm.sim);
    if (shouldDecide(arm.agent, arm.sim)) {
      await decide(arm.agent, arm.sim, request);
      arm.decisions.push(structuredClone(arm.sim.log.at(-1)));
    }
    if (arm.replies) {
      for (const prayer of arm.sim.inbox.filter((m) => m.kind === 'prayer')) sendCreatorReply(arm.sim, prayer.id, 'I received your words.');
    }
  }));
  if ((tick + 1) % DAY_LENGTH === 0) await checkpoint(tick + 1 === days * DAY_LENGTH);
}
