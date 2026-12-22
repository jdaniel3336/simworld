import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, logEntry, LOG_LIMIT } from '../src/sim.js';
import { createAgent, decide, applyDecision, shouldDecide, messageRejectReason, NEED_CHANGE, IDLE_CHECK_EVERY } from '../src/agent.js';

// Replace the global fetch with a stub whose response we control.
function stubFetch(handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  return () => { globalThis.fetch = original; };
}

const okResponse = (body) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

test('perceptions delivered while a decision is pending survive it', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  sim.perceptions.push('seen before asking');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const restore = stubFetch(async () => {
    await gate;
    return okResponse({ thought: 'ok', actions: [] });
  });
  try {
    const pending = decide(agent, sim);
    // A perception arrives while the model is still thinking.
    sim.perceptions.push('arrived during the wait');
    release();
    await pending;
  } finally {
    restore();
  }

  assert.deepEqual(sim.perceptions, ['arrived during the wait']);
  assert.equal(agent.pending, false);
});

test('perceptions included in the request are cleared once it completes', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  sim.perceptions.push('a', 'b');
  const restore = stubFetch(async () => okResponse({ thought: 'ok', actions: [] }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.deepEqual(sim.perceptions, []);
});

test('perceptions survive the offline fallback path too', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  sim.perceptions.push('before');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const restore = stubFetch(async () => {
    await gate;
    throw new TypeError('fetch failed');
  });
  try {
    const pending = decide(agent, sim);
    sim.perceptions.push('during');
    release();
    await pending;
  } finally {
    restore();
  }

  assert.equal(agent.mode, 'offline');
  assert.deepEqual(sim.perceptions, ['during']);
});

test('each AI decision adds one log entry with the state, thought, accepted actions and message', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  sim.perceptions.push('a bird called');
  const restore = stubFetch(async () => okResponse({
    thought: 'I should look at the tree.',
    actions: [{ type: 'rest', ticks: 4 }, { type: 'teleport' }],
    message: 'Hello?',
  }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.equal(sim.log.length, 1);
  const [entry] = sim.log;
  assert.equal(entry.offline, false);
  assert.equal(entry.error, null);
  assert.equal(entry.thought, 'I should look at the tree.');
  assert.deepEqual(entry.perceptions, ['a bird called']);
  assert.deepEqual(entry.actions, [{ type: 'rest', ticks: 4 }], 'only validated actions are logged');
  assert.equal(entry.message, 'Hello?');
  assert.deepEqual(entry.position, { x: sim.character.x, y: sim.character.y });
});

test('a decision made by the offline fallback is logged as offline with the error', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => { throw new TypeError('fetch failed'); });
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.equal(sim.log.length, 1);
  assert.equal(sim.log[0].offline, true);
  assert.equal(sim.log[0].error, 'fetch failed');
  assert.ok(sim.log[0].actions.length > 0, 'the fallback chose something');
});

test('applyDecision returns only the actions it accepted', () => {
  const sim = createSim(7);
  const accepted = applyDecision(sim, { actions: [{ type: 'wait' }, { type: 'nope' }, null] });
  assert.deepEqual(accepted, [{ type: 'wait' }]);
});

test('the decision log is capped at LOG_LIMIT, keeping the most recent entries', () => {
  const sim = createSim(7);
  for (let i = 0; i < LOG_LIMIT + 5; i++) logEntry(sim, { tick: i });
  assert.equal(sim.log.length, LOG_LIMIT);
  assert.equal(sim.log[0].tick, 5);
  assert.equal(sim.log.at(-1).tick, LOG_LIMIT + 4);
});

test('legacy AI message fields never deliver to the inbox', () => {
  const sim = createSim(7);
  applyDecision(sim, { message: 'Hello?' });
  applyDecision(sim, { message: 'Hello?' });
  applyDecision(sim, { message: '   ' });
  applyDecision(sim, {});
  applyDecision(sim, { message: 'Anyone there?' });
  assert.deepEqual(sim.inbox, []);
});

test('log entries include the raw reply, the busy state and the memory shown to the AI', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => okResponse({ thought: 'x', actions: [], raw: '{"thought":"x"}' }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  const [entry] = sim.log;
  assert.equal(entry.raw, '{"thought":"x"}');
  assert.deepEqual(entry.busy, { praying: false, moving: false, focus: null, resting: false });
  assert.deepEqual(entry.memory, []);
});

test('offline decisions log a null raw reply', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => { throw new TypeError('down'); });
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.equal(sim.log[0].raw, null);
});

test('shouldDecide asks on the first tick, then only when something changed', () => {
  const sim = createSim(7);
  const agent = createAgent();
  assert.equal(shouldDecide(agent, sim), true, 'first decision');
  agent.lastAsk = sim.tick;
  agent.lastBusy = false;
  agent.lastNeeds = { ...sim.character.needs };
  assert.equal(shouldDecide(agent, sim), false, 'idle with nothing new: no request');
  sim.perceptions.push('a bird');
  assert.equal(shouldDecide(agent, sim), true, 'new perception');
  sim.perceptions = [];
  sim.character.needs.energy -= NEED_CHANGE * 1.5;
  assert.equal(shouldDecide(agent, sim), true, 'need moved');
  sim.character.needs.energy += NEED_CHANGE * 1.5;
});

test('shouldDecide asks when an action finishes, and at the fallback interval', () => {
  const sim = createSim(7);
  const agent = createAgent();
  agent.lastAsk = sim.tick;
  agent.lastBusy = true;
  agent.lastNeeds = { ...sim.character.needs };
  assert.equal(shouldDecide(agent, sim), true, 'was busy, now idle');
  agent.lastBusy = false;
  sim.tick += IDLE_CHECK_EVERY;
  assert.equal(shouldDecide(agent, sim), true, 'fallback interval');
});

test('decide records busy state so the next check sees a finished action', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => okResponse({ thought: 'ok', actions: [] }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.equal(agent.lastBusy, false);
  assert.deepEqual(agent.lastNeeds, sim.character.needs);
});

test('an HTTP error from the server falls back to the offline wanderer and is logged', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => ({
    ok: false, status: 502, json: async () => ({ error: 'model reply was not valid JSON' }),
  }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.equal(agent.mode, 'offline');
  assert.equal(agent.error, 'model reply was not valid JSON');
  assert.equal(sim.log[0].offline, true);
});

test('applyDecision accepts at most four actions from one decision', () => {
  const sim = createSim(7);
  const five = Array.from({ length: 5 }, () => ({ type: 'wait' }));
  assert.equal(applyDecision(sim, { actions: five }).length, 4);
});

test('a message claiming an action the decision did not include is not sent, and the log says why', async () => {
  const sim = createSim(7);
  applyDecision(sim, { message: 'I just ate a berry.', actions: [{ type: 'wait' }] });
  assert.deepEqual(sim.inbox, [], 'not sent');
  const sim2 = createSim(7);
  applyDecision(sim2, { message: 'I just ate a berry.', actions: [{ type: 'eat', target: 'berry1' }] });
  assert.equal(sim2.inbox.length, 0, 'even an accompanying action cannot bypass prayer');
});

test('legacy message diagnostics explain that every direct message is disabled', () => {
  assert.match(messageRejectReason('The door is closed and the sky is grey.', []), /direct messages disabled/);
  assert.match(messageRejectReason('I am opening the door now.', []), /completed prayer/);
});

test('a decision that claims an action it did not take is logged with a reason', async () => {
  const sim = createSim(7);
  const agent = createAgent();
  const restore = stubFetch(async () => okResponse({ thought: 'x', actions: [], message: 'I am walking to the stream.' }));
  try {
    await decide(agent, sim);
  } finally {
    restore();
  }
  assert.match(sim.log[0].messageRejected, /completed prayer/);
  assert.equal(sim.inbox.length, 0);
});
