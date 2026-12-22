import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/sim.js';
import { createAgent, decide } from '../src/agent.js';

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
