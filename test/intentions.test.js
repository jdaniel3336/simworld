import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, step, snapshot, applyAction, applyReflection, understand, validateAction,
  EXHAUSTED, FORCED_REST } from '../src/sim.js';
import { intend, addDesire, plan, markStep, change, prioritize, interruptForNeed, resumeAfterNeed,
  noteInterest, MAX_ACTIVE, MAX_STEPS } from '../src/intentions.js';
import { toSaveObject, fromSaveObject } from '../src/persist.js';
import { inspect } from '../src/inspect.js';
import { reflect } from '../src/agent.js';

const run = (sim, n) => { for (let i = 0; i < n; i++) step(sim); };
const act = (sim, a) => { applyAction(sim, validateAction(a)); };
const last = (sim) => sim.character.outcomes.at(-1).result;

// SIM-201: desires come from experience and are not intentions until chosen
test('a reflection intention becomes a desire, not an intention', () => {
  const sim = createSim(7);
  applyReflection(sim, { conclusion: '', question: '', intention: 'I want to know why the nights are cold.' }, 10);
  assert.equal(sim.character.desires.length, 1);
  assert.equal(sim.character.desires[0].source, 'reflection');
  assert.equal(sim.character.intentions.length, 0, 'a desire does not start an intention by itself');
  run(sim, 50);
  assert.equal(sim.character.intentions.length, 0);
});

test('the same desire is not stored twice', () => {
  const sim = createSim(7);
  addDesire(sim.character, 'build a shelter', 1, 'reflection');
  assert.equal(addDesire(sim.character, 'build a shelter', 2, 'reflection'), null);
  assert.equal(sim.character.desires.length, 1);
});

// SIM-202 / SIM-203: zero, one or many intentions, each under the character's control
test('zero, one or several intentions can be held and each keeps its status', () => {
  const sim = createSim(7);
  assert.equal(snapshot(sim).intentions.length, 0);
  act(sim, { type: 'intend', text: 'Learn the bark of the pines' }); run(sim, 3);
  act(sim, { type: 'intend', text: 'Find out what is under the stone' }); run(sim, 3);
  assert.equal(snapshot(sim).intentions.length, 2);
  const [first] = sim.character.intentions;
  act(sim, { type: 'suspend', id: first.id, reason: 'something else first' }); run(sim, 3);
  assert.equal(first.status, 'suspended');
  assert.equal(snapshot(sim).intentions.find((i) => i.id === first.id).suspendedBy, 'chose');
  act(sim, { type: 'resume', id: first.id }); run(sim, 3);
  assert.equal(first.status, 'active');
});

test('an intention can be completed or abandoned with a stated reason, and then leaves the snapshot', () => {
  const sim = createSim(7);
  act(sim, { type: 'intend', text: 'Gather sticks' }); run(sim, 3);
  const id = sim.character.intentions[0].id;
  act(sim, { type: 'abandon', id, reason: 'the sticks are wet' }); run(sim, 3);
  const i = sim.character.intentions[0];
  assert.equal(i.status, 'abandoned');
  assert.equal(i.reason, 'the sticks are wet');
  assert.equal(snapshot(sim).intentions.length, 0, 'finished intentions are not shown');
  assert.deepEqual(i.history.map((h) => h.event), ['started', 'abandoned']);
});

test('the character cannot hold more than MAX_ACTIVE intentions at once', () => {
  const c = createSim(7).character;
  for (let k = 0; k < MAX_ACTIVE; k++) assert.ok(intend(c, { text: `goal ${k}` }, 0).ok);
  assert.ok(intend(c, { text: 'one too many' }, 0).error);
});

test('an invalid status change is refused and says why', () => {
  const sim = createSim(7);
  act(sim, { type: 'intend', text: 'Rest a while' }); run(sim, 3);
  const id = sim.character.intentions[0].id;
  act(sim, { type: 'resume', id }); run(sim, 3);
  assert.match(last(sim), /cannot resume an intention that is active/);
});

test('prioritize moves an open intention to the front, which is the priority order', () => {
  const c = createSim(7).character;
  intend(c, { text: 'first' }, 0); intend(c, { text: 'second' }, 0);
  prioritize(c, c.intentions[1].id, 1);
  assert.equal(c.intentions[0].text, 'second');
});

// SIM-204: plans are optional, revisable and can span days
test('a plan keeps its finished steps when it is revised', () => {
  const c = createSim(7).character;
  intend(c, { text: 'Make a fire', steps: ['gather sticks', 'find dry bark', 'light it'] }, 0);
  const id = c.intentions[0].id;
  markStep(c, id, 0, 5);
  plan(c, id, ['gather pine cones', 'dry them'], 9);
  assert.deepEqual(c.intentions[0].steps.map((s) => [s.text, s.done]), [
    ['gather sticks', true], ['gather pine cones', false], ['dry them', false],
  ]);
});

test('plans are capped at MAX_STEPS and a plan cannot be revised once the intention is finished', () => {
  const c = createSim(7).character;
  intend(c, { text: 'Long plan', steps: Array.from({ length: 20 }, (_, k) => `step ${k}`) }, 0);
  assert.equal(c.intentions[0].steps.length, MAX_STEPS);
  change(c, c.intentions[0].id, 'complete', 'done', 1);
  assert.match(plan(c, c.intentions[0].id, ['x'], 2).error, /no open intention/);
});

test('a plan can span days: it is still held after thousands of ticks', () => {
  const sim = createSim(7);
  act(sim, { type: 'intend', text: 'A long project', steps: ['start'] }); run(sim, 3);
  // The character eats whenever it is hungry, so only the passage of time is tested here.
  for (let k = 0; k < 2000; k++) {
    if (sim.character.needs.hunger > 0.8) sim.character.needs.hunger = 0.3;
    step(sim);
  }
  assert.equal(sim.character.intentions[0].status, 'active');
  assert.equal(snapshot(sim).intentions[0].steps[0].text, 'start');
});

// SIM-205: experience shapes interests as tendencies, not actions
test('an understanding raises an interest, which appears in the snapshot without starting any action', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  understand(sim, tree, 'bark');
  assert.equal(sim.character.interests.tree, 1);
  assert.equal(sim.actionQueue.length, 0, 'an interest never queues an action');
  assert.deepEqual(snapshot(sim).interests, [{ kind: 'tree', weight: 1 }]);
});

test('interests rank by how often experience drew the character there', () => {
  const c = createSim(7).character;
  noteInterest(c, 'rock'); noteInterest(c, 'tree'); noteInterest(c, 'tree');
  assert.deepEqual(Object.keys(c.interests), ['rock', 'tree']);
  const sim = createSim(7); sim.character.interests = c.interests;
  assert.equal(snapshot(sim).interests[0].kind, 'tree');
});

// SIM-206: needs interrupt intentions without discarding them
test('exhaustion suspends active intentions with the cause, and they resume once rested', () => {
  const sim = createSim(7);
  act(sim, { type: 'intend', text: 'Watch the stream' }); run(sim, 3);
  const i = sim.character.intentions[0];
  sim.character.needs.energy = EXHAUSTED - 0.01;
  step(sim);
  assert.equal(i.status, 'suspended');
  assert.equal(i.suspendedBy, 'exhausted');
  assert.equal(i.text, 'Watch the stream', 'the goal is kept');
  run(sim, FORCED_REST + 20);
  assert.equal(i.status, 'active');
  assert.equal(i.suspendedBy, null);
});

test('hunger suspends intentions and they resume only after eating', () => {
  const sim = createSim(7);
  act(sim, { type: 'intend', text: 'Study the cabin' }); run(sim, 3);
  sim.character.needs.hunger = 0.95;
  step(sim);
  const i = sim.character.intentions[0];
  assert.equal(i.suspendedBy, 'hungry');
  run(sim, 5);
  assert.equal(i.status, 'suspended', 'still hungry, still suspended');
  sim.character.needs.hunger = 0.3;
  step(sim);
  assert.equal(i.status, 'active');
});

test('a need never resumes an intention the character set aside itself', () => {
  const c = createSim(7).character;
  intend(c, { text: 'chosen pause' }, 0);
  const i = c.intentions[0];
  change(c, i.id, 'suspend', 'later', 1);
  resumeAfterNeed(c, 'exhausted', 2);
  assert.equal(i.status, 'suspended');
  interruptForNeed(c, 'hungry', 3);
  assert.equal(i.suspendedBy, 'chose', 'a suspension the character chose is not relabelled');
});

test('intention actions work even while exhausted, because they take no time', () => {
  const sim = createSim(7);
  sim.character.needs.energy = EXHAUSTED - 0.05;
  act(sim, { type: 'intend', text: 'Think it over' }); run(sim, 3);
  assert.equal(sim.character.intentions.length, 1);
});

// Validation, snapshot, persistence, inspector
test('intention actions are validated and malformed ones are dropped', () => {
  assert.equal(validateAction({ type: 'intend' }), null);
  assert.equal(validateAction({ type: 'plan', id: 'intention-1', steps: 'x' }), null);
  assert.equal(validateAction({ type: 'step_done', id: 'intention-1', index: 1.5 }), null);
  assert.deepEqual(validateAction({ type: 'intend', text: ' Dig ' }), { type: 'intend', text: 'Dig', desire: null, steps: [] });
});

test('intentions, desires and history survive a save and reload', () => {
  const sim = createSim(7);
  applyReflection(sim, { intention: 'to see the sea' }, 1);
  act(sim, { type: 'intend', desire: sim.character.desires[0].id, steps: ['walk north'] }); run(sim, 3);
  const restored = fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));
  assert.deepEqual(restored.character.intentions, sim.character.intentions);
  assert.deepEqual(restored.character.desires, sim.character.desires);
  assert.equal(restored.character.nextIntentionId, sim.character.nextIntentionId);
});

test('a save from before Phase 2 loads with empty goals', () => {
  const save = JSON.parse(JSON.stringify(toSaveObject(createSim(7))));
  for (const k of ['desires', 'intentions', 'interests', 'nextDesireId', 'nextIntentionId']) delete save.sim.character[k];
  const loaded = fromSaveObject(save);
  assert.deepEqual(loaded.character.intentions, []);
  assert.deepEqual(loaded.character.interests, {});
  assert.equal(loaded.character.nextIntentionId, 1);
});

test('the inspector shows goals, desires and interests, and the snapshot shows the same to the character only', () => {
  const sim = createSim(7);
  applyReflection(sim, { intention: 'to see the sea' }, 1);
  act(sim, { type: 'intend', text: 'Walk north' }); run(sim, 3);
  const view = inspect(sim);
  assert.equal(view.intentions[0].text, 'Walk north');
  assert.equal(view.desires[0].text, 'to see the sea');
  assert.ok('desires' in snapshot(sim) && 'intentions' in snapshot(sim));
});

test('the system prompt explains intention actions and says none are required', async () => {
  const { readFileSync } = await import('node:fs');
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const system = server.match(/const SYSTEM = `([\s\S]*?)`;/)[1];
  assert.match(system, /"type":"intend"/);
  assert.match(system, /You may hold no intentions/);
  assert.match(system, /Nobody assigns them/);
  assert.doesNotMatch(system, /\b(improve|improving|develop the world|build the world)\b/i);
});
