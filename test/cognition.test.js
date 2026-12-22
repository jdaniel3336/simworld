import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSim, step, snapshot, remember, understand, findObject, reflectionDue, reflectionInput,
  beginReflection, applyReflection, openQuestions, SIGNIFICANCE_MIN, REFLECT_AFTER, REFLECT_COOLDOWN,
  LONG_TERM_LIMIT } from '../src/sim.js';
import { reflect } from '../src/agent.js';
import { inspect } from '../src/inspect.js';
import { toSaveObject, fromSaveObject } from '../src/persist.js';

const episode = (sim, tick, significance = 2) =>
  remember(sim, { tick, object: 'tree1', kind: 'tree', attr: 'bark', significance });

// SIM-101: separate layers
test('understanding writes an episode and a long-term entry', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  understand(sim, tree, 'bark');
  assert.equal(sim.character.memory.length, 1);
  assert.equal(sim.character.longTerm.length, 1);
  assert.deepEqual(
    { kind: sim.character.longTerm[0].kind, object: tree.id, attr: 'bark' },
    { kind: 'understanding', object: tree.id, attr: 'bark' },
  );
});

test('long-term memory keeps entries past the episodic cap', () => {
  const sim = createSim(7);
  for (let i = 0; i < 80; i++) understand(sim, { id: `t${i}`, kind: 'tree' }, 'bark');
  assert.equal(sim.character.longTerm.length, 80, 'not dropped at the episodic limit');
  assert.ok(LONG_TERM_LIMIT > 80);
  assert.equal(snapshot(sim).longTerm.length, 10);
});

// SIM-103: significance
test('experiences below the significance threshold are not kept', () => {
  const sim = createSim(7);
  assert.equal(remember(sim, { tick: 1, kind: 'routine', significance: SIGNIFICANCE_MIN - 1 }), false);
  assert.equal(remember(sim, { tick: 2, kind: 'routine' }), false, 'no significance means routine');
  assert.equal(sim.character.memory.length, 0);
});

test('an idle stretch of 500 ticks records fewer than ten episodes', () => {
  const sim = createSim(7);
  for (let i = 0; i < 500; i++) step(sim);
  assert.ok(sim.character.memory.length < 10, `got ${sim.character.memory.length}`);
});

// SIM-104: reflection
test('reflection waits for enough new episodes and then for the cooldown', () => {
  const sim = createSim(7);
  for (let i = 0; i < REFLECT_AFTER - 1; i++) episode(sim, sim.tick);
  assert.equal(reflectionDue(sim), false, 'not enough new experiences');
  episode(sim, sim.tick);
  assert.equal(reflectionDue(sim), true);
  beginReflection(sim);
  episode(sim, sim.tick); episode(sim, sim.tick); episode(sim, sim.tick);
  assert.equal(reflectionDue(sim), false, 'cooldown after an attempt');
  for (let i = 0; i < REFLECT_COOLDOWN; i++) step(sim);
  assert.equal(reflectionDue(sim), true, 'due again after the cooldown');
});

test('a reflection stores conclusions, open questions and only covers the new episodes', () => {
  const sim = createSim(7);
  for (let i = 0; i < REFLECT_AFTER; i++) episode(sim, sim.tick);
  const input = reflectionInput(sim);
  assert.equal(input.episodes.length, REFLECT_AFTER);
  const startedAt = beginReflection(sim);
  applyReflection(sim, { conclusion: 'The nights are cold.', question: 'Can warmth be kept?', intention: '' }, startedAt);
  assert.equal(sim.character.longTerm.at(-1).kind, 'reflection');
  assert.equal(sim.character.longTerm.at(-1).text, 'The nights are cold.');
  assert.deepEqual(openQuestions(sim), ['Can warmth be kept?']);
  assert.equal(reflectionInput(sim).episodes.length, 0, 'covered episodes are not offered again');
});

test('a reflection with empty fields still counts as done, so it does not repeat at once', () => {
  const sim = createSim(7);
  for (let i = 0; i < REFLECT_AFTER; i++) episode(sim, sim.tick);
  applyReflection(sim, {}, beginReflection(sim));
  assert.equal(sim.character.longTerm.length, 0);
  assert.equal(reflectionDue(sim), false);
});

test('reflect() applies the model reply, and a failed request waits out the cooldown', async () => {
  const sim = createSim(7);
  for (let i = 0; i < REFLECT_AFTER; i++) episode(sim, sim.tick);
  const ok = await reflect(sim, async (url, opts) => {
    assert.equal(url, '/reflect');
    assert.ok(JSON.parse(opts.body).episodes.length > 0);
    return { ok: true, json: async () => ({ conclusion: 'I understand bark.', question: '', intention: '' }) };
  });
  assert.equal(ok, true);
  assert.equal(sim.character.reflections.length, 1);

  const sim2 = createSim(7);
  for (let i = 0; i < REFLECT_AFTER; i++) episode(sim2, sim2.tick);
  const failed = await reflect(sim2, async () => { throw new Error('offline'); });
  assert.equal(failed, false);
  assert.equal(reflectionDue(sim2), false, 'no retry straight away');
});

// SIM-105: inspector is separate from the character's view
test('the character snapshot does not include inspector-only fields', () => {
  const sim = createSim(7);
  episode(sim, 0);
  applyReflection(sim, { conclusion: 'c', question: 'q', intention: 'i' }, 0);
  const snap = snapshot(sim);
  for (const key of ['reflections', 'reflection', 'questions', 'recentDecisions', 'layers', 'beliefs']) {
    assert.equal(key in snap, false, `${key} must not be in the snapshot`);
  }
  assert.deepEqual(snap.openQuestions, ['q']);
});

test('the inspector shows every layer and does not change the simulation', () => {
  const sim = createSim(7);
  episode(sim, 0);
  applyReflection(sim, { conclusion: 'c', question: 'q', intention: 'i' }, 0);
  const before = JSON.stringify(snapshot(sim));
  const view = inspect(sim);
  assert.equal(view.layers.episodic.count, 1);
  assert.equal(view.layers.longTerm.count, 1);
  assert.equal(view.reflections[0].intention, 'i');
  assert.equal(JSON.stringify(snapshot(sim)), before);
});

// SIM-102: persistence of the cognitive state
test('reflection state survives a save and reload', () => {
  const sim = createSim(7);
  episode(sim, 0);
  understand(sim, findObject(sim.world, 'tree1') ?? sim.world.objects[0], 'bark');
  applyReflection(sim, { conclusion: 'c', question: 'q', intention: 'i' }, 5);
  const restored = fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));
  assert.deepEqual(restored.character.longTerm, sim.character.longTerm);
  assert.deepEqual(restored.character.questions, sim.character.questions);
  assert.deepEqual(restored.character.reflections, sim.character.reflections);
  assert.deepEqual(restored.character.reflection, sim.character.reflection);
});

test('a save from before these fields existed loads with defaults', () => {
  const sim = createSim(7);
  const save = JSON.parse(JSON.stringify(toSaveObject(sim)));
  for (const k of ['longTerm', 'questions', 'reflections', 'reflection']) delete save.sim.character[k];
  const loaded = fromSaveObject(save);
  assert.deepEqual(loaded.character.longTerm, []);
  assert.deepEqual(loaded.character.questions, []);
  assert.deepEqual(loaded.character.reflections, []);
  assert.deepEqual(loaded.character.reflection, { upTo: -1, attemptAt: -1e9 });
  assert.equal(reflectionDue(loaded), false);
});

// SIM-106: system prompt wording
test('the system prompt encourages exploration and does not tell the character to improve the world', () => {
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const system = server.match(/const SYSTEM = `([\s\S]*?)`;/)[1];
  assert.match(system, /not necessarily everything that is possible/);
  assert.match(system, /experiment/);
  assert.match(system, /rest/);
  assert.doesNotMatch(system, /\b(improve|improving|develop the world|build the world)\b/i);
});
