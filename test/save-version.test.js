import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, step } from '../src/sim.js';
import { readSave, toSaveObject, SAVE_VERSION } from '../src/persist.js';

test('a save from this version is loaded and keeps its seed and layers', () => {
  const sim = createSim(11);
  for (let i = 0; i < 20; i++) step(sim);
  const r = readSave(JSON.stringify(toSaveObject(sim)));
  assert.equal(r.status, 'loaded');
  assert.equal(r.sim.world.seed, 11);
  assert.equal(r.sim.tick, 20);
  assert.deepEqual(r.sim.character.longTerm, sim.character.longTerm);
});

test('a save from a newer version is reported and not loaded', () => {
  const save = { ...toSaveObject(createSim(7)), version: SAVE_VERSION + 1 };
  const r = readSave(JSON.stringify(save));
  assert.equal(r.status, 'newer');
  assert.equal(r.version, SAVE_VERSION + 1);
  assert.equal(r.sim, undefined);
});

test('unreadable or incomplete saves are reported as invalid', () => {
  assert.equal(readSave('not json').status, 'invalid');
  assert.equal(readSave(JSON.stringify({ version: SAVE_VERSION, sim: {} })).status, 'invalid');
});

test('nothing stored is reported as none', () => {
  assert.equal(readSave(null).status, 'none');
});
