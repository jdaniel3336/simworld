import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, step, snapshot, applyAction, validateAction, findObject } from '../src/sim.js';
import { classify, attemptKey, materialOf, repeatNote, recurringLimitations, REPEAT_NOTE_AT, EXPERIMENTS_KEPT } from '../src/experiments.js';
import { toSaveObject, fromSaveObject } from '../src/persist.js';
import { inspect } from '../src/inspect.js';
import { readFileSync } from 'node:fs';

const run = (sim, n) => { for (let i = 0; i < n; i++) step(sim); };
const act = (sim, a) => applyAction(sim, validateAction(a));
const last = (sim) => sim.character.outcomes.at(-1).result;
// Put the character next to a named object.
function standBy(sim, id) {
  const o = findObject(sim.world, id);
  sim.character.x = o.x; sim.character.y = o.y - 1; sim.character.path = [];
  return o;
}
const rock = (sim) => sim.world.objects.find((o) => o.kind === 'rock');
const tree = (sim) => sim.world.objects.find((o) => o.kind === 'tree');

// SIM-301: the attempt action
test('an attempt needs a method; the other fields are optional and trimmed', () => {
  assert.equal(validateAction({ type: 'attempt', intention: 'x' }), null);
  const a = validateAction({ type: 'attempt', intention: ' Make a cup ', objects: ['rock3', 'x', 'y', 'z'], method: 'hollow the wood', expected: 'a cup' });
  assert.equal(a.intention, 'Make a cup');
  assert.equal(a.objects.length, 3, 'at most three objects');
});

test('an attempt names objects that are nearby or carried; unresolved names are left out', () => {
  const sim = createSim(7);
  const r = rock(sim);
  standBy(sim, r.id);
  act(sim, { type: 'attempt', intention: 'test', objects: [r.id, 'nonexistent-thing'], method: 'tap it' });
  run(sim, 3);
  assert.equal(sim.character.experiments.at(-1).status, 'unsupported');
  assert.equal(sim.character.experiments.at(-1).objects.length, 2, 'the request itself is kept as written');
});

test('an attempt with nothing within reach fails and says so', () => {
  const sim = createSim(7);
  act(sim, { type: 'attempt', intention: 'reach far', objects: ['tree1'], method: 'pull it' });
  run(sim, 3);
  assert.equal(sim.character.experiments.at(-1).status, 'failed');
  assert.match(last(sim), /nothing within reach/);
});

// SIM-302: combinations and transformations, by general rules and stored on the object
test('scraping wood with stone is a partial change, stored on the wood, not a scripted invention', () => {
  const sim = createSim(7);
  const r = rock(sim); const t = tree(sim);
  sim.character.x = t.x; sim.character.y = t.y - 1; sim.character.path = [];
  sim.character.inventory.push('stone'); // carried stone counts as a hard tool
  act(sim, { type: 'attempt', intention: 'mark the bark', objects: [t.id, 'stone'], method: 'scrape the bark with the stone' });
  run(sim, 3);
  const e = sim.character.experiments.at(-1);
  assert.equal(e.status, 'partial');
  assert.equal(t.condition, 'scraped');
  assert.match(e.observation, /shape did not change/);
  assert.ok(r);
});

test('two objects put together with no matching rule are unsupported, and nothing changes', () => {
  const sim = createSim(7);
  standBy(sim, rock(sim).id);
  sim.character.inventory.push('stick');
  act(sim, { type: 'attempt', intention: 'bind them', objects: ['stick', rock(sim).id], method: 'tie the stick to the rock' });
  run(sim, 3);
  assert.equal(sim.character.experiments.at(-1).status, 'unsupported');
  assert.match(sim.character.experiments.at(-1).observation, /did not hold together/);
});

test('scraping wood without anything hard is a failure', () => {
  const sim = createSim(7);
  const t = tree(sim);
  sim.character.x = t.x; sim.character.y = t.y - 1; sim.character.path = [];
  act(sim, { type: 'attempt', intention: 'carve', objects: [t.id], method: 'carve with my hands' });
  run(sim, 3);
  assert.equal(sim.character.experiments.at(-1).status, 'failed');
  assert.equal(t.condition, undefined, 'a failure changes nothing');
});

test('a changed object keeps its condition across save and reload', () => {
  const sim = createSim(7);
  const t = tree(sim);
  t.condition = 'scraped';
  const restored = fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));
  assert.equal(findObject(restored.world, t.id).condition, 'scraped');
});

// SIM-303: structured outcomes, and the four statuses
test('classify returns one of the four statuses with an observation, never an explanation', () => {
  const stone = { id: 's', label: 'rock', material: 'stone', hard: true };
  const wood = { id: 'w', label: 'stick', material: 'wood', hard: false };
  const cases = [
    [classify({ method: 'scrape the stick with the rock' }, [wood, stone]), 'partial'],
    [classify({ method: 'scrape the stick' }, [wood]), 'failed'],
    [classify({ method: 'tie them' }, [wood, stone]), 'unsupported'],
    [classify({ method: 'anything' }, []), 'failed'],
  ];
  for (const [r, status] of cases) {
    assert.equal(r.status, status);
    assert.ok(r.observation.length > 0);
    assert.doesNotMatch(r.observation, /function|code|simulation|not implemented|not supported|software/i);
  }
});

test('no attempt is reported as successful yet, because no rule changes an object into something new', () => {
  const sim = createSim(7);
  const t = tree(sim); standBy(sim, t.id);
  act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: 'shake the tree' });
  run(sim, 3);
  assert.notEqual(sim.character.experiments.at(-1).status, 'successful');
});

// SIM-304: experiment memory
test('experiments are kept, capped, and shown to the character most recent first-to-last', () => {
  const sim = createSim(7);
  const t = tree(sim); standBy(sim, t.id);
  for (let i = 0; i < EXPERIMENTS_KEPT + 3; i++) {
    act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: `shake in way ${i}` });
    run(sim, 3);
  }
  assert.equal(sim.character.experiments.length, EXPERIMENTS_KEPT);
  assert.equal(snapshot(sim).experiments.length, 5);
  assert.match(snapshot(sim).experiments.at(-1).method, /way 32/);
});

test('experiments survive save and reload', () => {
  const sim = createSim(7);
  const t = tree(sim); standBy(sim, t.id);
  act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: 'poke it' });
  run(sim, 3);
  const restored = fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));
  assert.deepEqual(restored.character.experiments, sim.character.experiments);
});

// SIM-305: developer record of limitations, kept out of the character's view
test('unsupported attempts are counted by key, and recurring ones are listed for the developer only', () => {
  const sim = createSim(7);
  const t = tree(sim); standBy(sim, t.id);
  for (let i = 0; i < 2; i++) { act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: 'whistle at it' }); run(sim, 3); }
  const key = attemptKey({ objects: [t.id], method: 'whistle at it' });
  assert.equal(sim.limitations[key].count, 2);
  assert.equal(recurringLimitations(sim).length, 1);
  const snap = snapshot(sim);
  assert.equal('limitations' in snap, false);
  assert.equal(JSON.stringify(snap).includes('recurring'), false);
  assert.equal(inspect(sim).recurringLimitations.length, 1);
});

test('limitations survive save and reload', () => {
  const sim = createSim(7);
  sim.limitations = { k: { key: 'k', count: 3, firstTick: 1, lastTick: 2, observation: 'x' } };
  const restored = fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(sim))));
  assert.deepEqual(restored.limitations, sim.limitations);
});

// SIM-306: repetition is noted, never refused
test('three similar attempts with no success produce a note, and a repeat is still accepted', () => {
  const sim = createSim(7);
  const t = tree(sim); standBy(sim, t.id);
  for (let i = 0; i < REPEAT_NOTE_AT; i++) { act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: 'lick it' }); run(sim, 3); }
  assert.ok(snapshot(sim).experimentNote, 'a note is shown');
  assert.equal(snapshot(sim).experimentNote.times, REPEAT_NOTE_AT);
  act(sim, { type: 'attempt', intention: 'try', objects: [t.id], method: 'lick it' }); run(sim, 3);
  assert.equal(sim.character.experiments.length, REPEAT_NOTE_AT + 1, 'the repeat was carried out');
});

test('a success in the run breaks the repetition note', () => {
  const experiments = [
    { key: 'a', status: 'failed', method: 'm' }, { key: 'a', status: 'successful', method: 'm' },
    { key: 'a', status: 'failed', method: 'm' }, { key: 'a', status: 'failed', method: 'm' },
  ];
  assert.equal(repeatNote({ experiments }), null, 'the note counts only the latest run, and the run is broken by a success');
});

test('the prompt explains attempts and says repetition is the character\'s own choice', () => {
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const system = server.match(/const SYSTEM = `([\s\S]*?)`;/)[1];
  assert.match(system, /"type":"attempt"/);
  assert.match(system, /Repeating an attempt is your choice/);
  assert.doesNotMatch(system, /\b(improve|improving|develop the world|build the world)\b/i);
});

test('materials follow names first and kinds second', () => {
  assert.equal(materialOf('stick', 'item'), 'wood');
  assert.equal(materialOf('rock', 'rock'), 'stone');
  assert.equal(materialOf('pine cone', 'item'), 'plant');
  assert.equal(materialOf('', 'tree'), 'wood');
});
