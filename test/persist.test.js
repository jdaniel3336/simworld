import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, step, enqueueAction, sendUserMessage, snapshot } from '../src/sim.js';
import { SAVE_VERSION, toSaveObject, fromSaveObject, loadOrCreate } from '../src/persist.js';

// What the page does: stringify on save, parse on load.
const roundTrip = (sim) => fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));

function busySim() {
  const sim = createSim(7);
  for (let i = 0; i < 25; i++) step(sim);
  enqueueAction(sim, { type: 'rest', ticks: 5 });
  sendUserMessage(sim, 'hello from outside');
  return sim;
}

test('a saved sim restores the same state after a JSON round trip', () => {
  const sim = busySim();
  const restored = roundTrip(sim);
  assert.deepEqual(restored, sim);
});

test('the restored sim keeps evolving exactly as the original would', () => {
  const sim = busySim();
  const restored = roundTrip(sim);
  for (let i = 0; i < 40; i++) {
    step(sim);
    step(restored);
  }
  assert.deepEqual(restored.character, sim.character);
  assert.deepEqual(restored.inbox, sim.inbox);
  assert.deepEqual(restored.world.objects, sim.world.objects);
});

test('a save with another version is ignored', () => {
  const save = toSaveObject(busySim());
  save.version = SAVE_VERSION + 1;
  assert.equal(fromSaveObject(JSON.parse(JSON.stringify(save))), null);
});

test('malformed saves are ignored rather than loaded', () => {
  assert.equal(fromSaveObject(null), null);
  assert.equal(fromSaveObject({ version: SAVE_VERSION }), null);
  const broken = toSaveObject(busySim());
  delete broken.sim.world;
  assert.equal(fromSaveObject(JSON.parse(JSON.stringify(broken))), null);
});

test('loadOrCreate starts a fresh sim when storage is empty or corrupt', () => {
  const fresh = loadOrCreate(null, 7);
  assert.equal(fresh.tick, 0);
  assert.equal(loadOrCreate('not json', 7).tick, 0);
  assert.equal(loadOrCreate('{"version":999}', 7).tick, 0);
});

test('loadOrCreate restores a saved sim', () => {
  const sim = busySim();
  const loaded = loadOrCreate(JSON.stringify(toSaveObject(sim)), 7);
  assert.equal(loaded.tick, sim.tick);
  assert.deepEqual(loaded.inbox, sim.inbox);
});

test('a save from before memory and outcomes existed loads with empty lists', () => {
  const save = toSaveObject(busySim());
  delete save.sim.character.memory;
  delete save.sim.character.outcomes;
  const loaded = fromSaveObject(JSON.parse(JSON.stringify(save)));
  assert.deepEqual(loaded.character.memory, []);
  assert.deepEqual(loaded.character.outcomes, []);
  assert.doesNotThrow(() => snapshot(loaded));
});
