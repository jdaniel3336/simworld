import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSim, step, enqueueAction, queuePerception, updateAwareness, findPath,
  validateAction, snapshot, sendUserMessage, findObject, ACTION_START_DELAY,
  PERCEPTION_DELAY, AWARE_RATE, CABIN, remember, MEMORY_LIMIT, MEMORY_IN_SNAPSHOT, createWorld, applyAction, recordDecision, MILESTONES, BERRY_REGROW, FORCED_REST, lightAt, isNight, DAY_LENGTH, NIGHT_DRAIN, FAILURE_MEMORY, buildOptions, describeDoing, describeNeeds, isBlocked, repeatRun, DECISION_HISTORY,
} from '../src/sim.js';

test('awareness grows faster the longer focus lasts (compounding)', () => {
  const obj = { awareness: { shape: 0 } };
  const gains = [];
  let prev = 0;
  for (let i = 0; i < 200; i++) {
    const now = updateAwareness(obj, 'shape', true);
    gains.push(now - prev);
    prev = now;
  }
  // Before the cap is reached, each gain is larger than the last.
  assert.ok(gains[10] > gains[1], 'gains grow as awareness grows');
  assert.ok(gains[20] > gains[10]);
  assert.ok(prev <= 1, 'capped at 1');
  assert.equal(gains[199], 0, 'no further gain once capped');
});

test('awareness decays slowly when not focused and never below 0', () => {
  const obj = { awareness: { shape: 0.5 } };
  const after = updateAwareness(obj, 'shape', false);
  assert.ok(after < 0.5 && after > 0.49);
  obj.awareness.shape = 0;
  assert.equal(updateAwareness(obj, 'shape', false), 0);
});

test('a single focus tick raises awareness by AWARE_RATE from zero', () => {
  const obj = { awareness: { bark: 0 } };
  assert.ok(Math.abs(updateAwareness(obj, 'bark', true) - AWARE_RATE) < 1e-9);
});

test('actions start only after ACTION_START_DELAY ticks', () => {
  const sim = createSim(7);
  enqueueAction(sim, { type: 'rest', ticks: 5 });
  for (let i = 0; i < ACTION_START_DELAY - 1; i++) step(sim);
  assert.equal(sim.character.resting, 0, 'not started early');
  step(sim);
  assert.ok(sim.character.resting > 0, 'started on time');
});

test('perceptions are delivered only after PERCEPTION_DELAY ticks', () => {
  const sim = createSim(7);
  queuePerception(sim, 'hello');
  for (let i = 0; i < PERCEPTION_DELAY - 1; i++) step(sim);
  assert.equal(sim.perceptions.length, 0, 'not delivered early');
  step(sim);
  assert.deepEqual(sim.perceptions, ['hello']);
});

test('user messages reach the character as perceptions after the delay', () => {
  const sim = createSim(7);
  sendUserMessage(sim, 'the tree is worth a look');
  assert.equal(sim.inbox.at(-1).from, 'user');
  for (let i = 0; i < PERCEPTION_DELAY; i++) step(sim);
  assert.ok(sim.perceptions.some((p) => p.includes('the tree is worth a look')));
});

test('focus on a tree builds awareness only once the character is standing there', () => {
  const sim = createSim(7);
  // Pick a reachable tree that is a few steps away, so the test is not about walking far.
  const tree = sim.world.objects
    .filter((o) => o.kind === 'tree')
    .find((o) => {
      const p = findPath(sim.world, sim.character, { x: o.x, y: o.y, allowBlocked: true });
      return p && p.length >= 2 && p.length <= 8;
    });
  assert.ok(tree, 'a nearby reachable tree exists');
  enqueueAction(sim, { type: 'focus', target: tree.id, attr: 'bark', ticks: 40 });
  // Walking takes time: awareness should not move until the character arrives.
  for (let i = 0; i < 3; i++) step(sim);
  assert.equal(tree.awareness.bark, 0, 'no awareness while still walking');
  for (let i = 0; i < 80; i++) step(sim);
  assert.ok(tree.awareness.bark > 0.2, `awareness grew to ${tree.awareness.bark}`);
});

test('pathing reaches a tile adjacent to an object, never through it', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  const path = findPath(sim.world, sim.character, { x: tree.x, y: tree.y, allowBlocked: true });
  assert.ok(path, 'path exists');
  const end = path.at(-1) ?? sim.character;
  assert.ok(Math.abs(end.x - tree.x) + Math.abs(end.y - tree.y) === 1, 'ends next to the tree');
  assert.ok(!path.some((p) => p.x === tree.x && p.y === tree.y), 'never steps into the tree');
});

test('the character starts inside the cabin area on the hill', () => {
  const sim = createSim(7);
  const cabin = findObject(sim.world, 'cabin');
  assert.equal(cabin.x, CABIN.x);
  assert.equal(cabin.y, CABIN.y);
  const elev = sim.world.tiles[sim.character.y][sim.character.x].elevation;
  assert.ok(elev >= 3, 'hilltop is high ground');
});

test('validateAction rejects malformed actions and keeps valid ones', () => {
  assert.equal(validateAction({ type: 'teleport' }), null);
  assert.equal(validateAction({ type: 'move' }), null);
  assert.deepEqual(validateAction({ type: 'move', target: 'tree3' }), { type: 'move', target: 'tree3' });
  assert.deepEqual(validateAction({ type: 'rest', ticks: 4 }), { type: 'rest', ticks: 4 });
  assert.equal(validateAction({ type: 'focus' }), null);
});

test('the same seed gives the same object ids, however many worlds were made before', () => {
  const ids = (world) => world.objects.map((o) => o.id);
  const first = ids(createWorld(7));
  createWorld(3);
  createWorld(11);
  const second = ids(createWorld(7));
  assert.deepEqual(second, first);
  assert.equal(first[0], 'cabin');
  assert.equal(new Set(first).size, first.length, 'ids are unique within a world');
});

test('reaching understanding writes a memory entry with tick, object, kind and attribute', () => {
  const sim = createSim(7);
  // Stand next to a tree and focus on one attribute until it is understood.
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  sim.character.x = tree.x; sim.character.y = tree.y - 1;
  sim.character.path = [];
  sim.character.focus = { objectId: tree.id, attr: 'bark', ticksLeft: 999 };
  for (let i = 0; i < 300 && tree.awareness.bark < 0.5; i++) step(sim);
  assert.ok(tree.awareness.bark >= 0.5, 'awareness reached 0.5');
  assert.equal(sim.character.memory.length, 1);
  const [m] = sim.character.memory;
  assert.deepEqual(
    { object: m.object, kind: m.kind, attr: m.attr },
    { object: tree.id, kind: 'tree', attr: 'bark' },
  );
  assert.ok(m.tick > 0 && m.tick <= sim.tick);
});

test('memory is capped, and the snapshot shows only the most recent entries', () => {
  const sim = createSim(7);
  for (let i = 0; i < MEMORY_LIMIT + 15; i++) {
    remember(sim, { tick: i, object: 'tree1', kind: 'tree', attr: 'bark', significance: 2 });
  }
  assert.equal(sim.character.memory.length, MEMORY_LIMIT);
  assert.equal(sim.character.memory[0].tick, 15, 'oldest entries were dropped');
  const snap = snapshot(sim);
  assert.equal(snap.memory.length, MEMORY_IN_SNAPSHOT);
  assert.equal(snap.memory.at(-1).tick, MEMORY_LIMIT + 14);
});

test('snapshot exposes nearby objects and their awareness for the AI', () => {
  const sim = createSim(7);
  const snap = snapshot(sim);
  assert.ok(snap.nearby.length > 0);
  assert.ok(snap.nearby.every((o) => typeof o.id === 'string' && o.awareness));
  assert.ok(snap.position.elevation >= 0);
});

test('moves record why they did or did not start', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  applyAction(sim, { type: 'move', x: sim.character.x, y: sim.character.y });
  applyAction(sim, { type: 'move', target: 'nope' });
  applyAction(sim, { type: 'move', x: tree.x, y: tree.y });
  const results = sim.character.outcomes.map((o) => o.result);
  assert.deepEqual(results, ['already there', 'target not found', 'that tile is blocked']);
});

test('a finished focus records its result, and the snapshot shows recent outcomes', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  sim.character.x = tree.x; sim.character.y = tree.y - 1;
  applyAction(sim, { type: 'focus', target: tree.id, attr: 'bark', ticks: 2 });
  for (let i = 0; i < 5; i++) step(sim);
  const last = sim.character.outcomes.at(-1);
  assert.equal(last.action, `focus ${tree.id}`);
  assert.match(last.result, /^finished; bark awareness is /);
  assert.ok(snapshot(sim).outcomes.length >= 1);
});

test('repeated identical decisions are counted and flagged to the AI', () => {
  const sim = createSim(7);
  const rest = [{ type: 'rest', ticks: 4 }];
  recordDecision(sim, 'tired', rest);
  recordDecision(sim, 'still tired', rest);
  assert.equal(repeatRun(sim), 2);
  assert.equal(snapshot(sim).repeated, null, 'two repeats are not yet flagged');
  recordDecision(sim, 'again', rest);
  assert.equal(snapshot(sim).repeated.times, 3);
  recordDecision(sim, 'something new', [{ type: 'wait' }]);
  assert.equal(repeatRun(sim), 1);
  assert.equal(snapshot(sim).repeated, null, 'a different decision clears the flag');
  assert.equal(snapshot(sim).previousDecisions.length, 3);
});

test('the decision history is capped', () => {
  const sim = createSim(7);
  for (let i = 0; i < DECISION_HISTORY + 4; i++) recordDecision(sim, `t${i}`, [{ type: 'wait' }]);
  assert.equal(sim.decisions.length, DECISION_HISTORY);
});

test('awareness announces 25%, 50% and 75% once each while studying', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  sim.character.x = tree.x; sim.character.y = tree.y - 1;
  sim.character.focus = { objectId: tree.id, attr: 'shape', ticksLeft: 9999 };
  for (let i = 0; i < 400 && tree.awareness.shape < 0.8; i++) step(sim);
  for (let i = 0; i <= PERCEPTION_DELAY; i++) step(sim); // let the last announcement arrive
  const milestoneTexts = sim.perceptions.filter((t) => /beginning to notice|understand|fully understanding/.test(t));
  assert.equal(milestoneTexts.length, 3, 'one announcement per level');
  assert.match(milestoneTexts[0], /beginning to notice/);
  assert.match(milestoneTexts[2], /fully understanding/);
});

test('a focus session that reaches no milestone says nothing new came of it', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  sim.character.x = tree.x; sim.character.y = tree.y - 1;
  applyAction(sim, { type: 'focus', target: tree.id, attr: 'leaves', ticks: 2 });
  for (let i = 0; i < 5; i++) step(sim);
  assert.ok(sim.perceptions.some((t) => /Nothing new came of studying the leaves/.test(t)));
});

test('eating a berry from beside the bush lowers hunger and uses one berry', () => {
  const sim = createSim(7);
  const bush = sim.world.objects.find((o) => o.kind === 'berries');
  sim.character.x = bush.x; sim.character.y = bush.y - 1;
  sim.character.needs.hunger = 0.9;
  const food = bush.food;
  applyAction(sim, { type: 'eat', target: bush.id });
  assert.equal(bush.food, food - 1);
  assert.ok(Math.abs(sim.character.needs.hunger - 0.5) < 1e-9);
});

test('berry bushes grow back one berry at a time', () => {
  const sim = createSim(7);
  const bush = sim.world.objects.find((o) => o.kind === 'berries');
  bush.food = 0;
  for (let i = 0; i < BERRY_REGROW; i++) step(sim);
  assert.equal(bush.food, 1);
});

test('exhaustion forces rest, and other actions are refused until it passes', () => {
  const sim = createSim(7);
  sim.character.needs.energy = 0.1;
  step(sim);
  assert.ok(sim.character.resting >= FORCED_REST - 1, 'forced rest started');
  applyAction(sim, { type: 'move', x: 1, y: 1 });
  assert.equal(sim.character.path.length, 0, 'move refused while exhausted');
  assert.equal(sim.character.outcomes.at(-1).result, 'too tired; resting first');
});

test('comfort rises near the cabin and falls away from it', () => {
  const near = createSim(7);
  near.character.needs.comfort = 0.5;
  for (let i = 0; i < 10; i++) step(near);
  assert.ok(near.character.needs.comfort > 0.5);

  const far = createSim(7);
  far.character.x = 0; far.character.y = 39;
  far.character.needs.comfort = 0.5;
  for (let i = 0; i < 10; i++) step(far);
  assert.ok(far.character.needs.comfort < 0.5);
});

test('the day has a light cycle: noon is bright, midnight is dark', () => {
  assert.equal(lightAt(0), 1);
  assert.ok(Math.abs(lightAt(DAY_LENGTH / 2)) < 1e-9);
  assert.equal(isNight(0), false);
  assert.equal(isNight(DAY_LENGTH / 2), true);
  const sim = createSim(7);
  sim.tick = DAY_LENGTH / 2;
  assert.equal(snapshot(sim).time.night, true);
});

test('energy drains faster at night than by day', () => {
  const day = createSim(7);
  const night = createSim(7);
  night.tick = DAY_LENGTH / 2 - 1;
  const d0 = day.character.needs.energy, n0 = night.character.needs.energy;
  for (let i = 0; i < 10; i++) { step(day); step(night); }
  const dayDrop = d0 - day.character.needs.energy;
  const nightDrop = n0 - night.character.needs.energy;
  assert.ok(nightDrop > dayDrop * (NIGHT_DRAIN - 0.5), `night ${nightDrop} vs day ${dayDrop}`);
});

test('an item can be picked up, carried, and dropped again', () => {
  const sim = createSim(7);
  const item = sim.world.objects.find((o) => o.kind === 'item');
  sim.character.x = item.x; sim.character.y = item.y;
  applyAction(sim, { type: 'pick', target: item.id });
  assert.deepEqual(sim.character.inventory, [item.name]);
  assert.equal(findObject(sim.world, item.id), undefined, 'gone from the ground');
  applyAction(sim, { type: 'drop', item: item.name });
  assert.deepEqual(sim.character.inventory, []);
  assert.ok(sim.world.objects.some((o) => o.kind === 'item' && o.name === item.name && o.x === item.x && o.y === item.y));
});

test('the cabin door opens and closes only when the character is near the cabin', () => {
  const sim = createSim(7);
  const cabin = findObject(sim.world, 'cabin');
  sim.character.x = 0; sim.character.y = 39;
  applyAction(sim, { type: 'door', open: true });
  assert.equal(cabin.doorOpen, false, 'too far to open it');
  sim.character.x = cabin.x; sim.character.y = cabin.y + 1;
  applyAction(sim, { type: 'door', open: true });
  assert.equal(cabin.doorOpen, true);
  assert.equal(snapshot(sim).nearby.find((o) => o.id === 'cabin').doorOpen, true);
});

test('two failed moves to the same target make the character avoid it for a while', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  applyAction(sim, { type: 'move', x: tree.x, y: tree.y });
  applyAction(sim, { type: 'move', x: tree.x, y: tree.y });
  assert.equal(snapshot(sim).failures.length, 1, 'failure remembered with its cause');
  assert.equal(snapshot(sim).failures[0].cause, 'that tile is blocked');
  applyAction(sim, { type: 'move', x: tree.x, y: tree.y });
  assert.match(sim.character.outcomes.at(-1).result, /^avoided: that tile is blocked 2 times already/);
  for (let i = 0; i < FAILURE_MEMORY + 1; i++) step(sim);
  assert.equal(snapshot(sim).failures.length, 0, 'forgotten after the memory runs out');
});

test('the snapshot says which objects are blocked and how many steps away they are', () => {
  const sim = createSim(7);
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  const snap = snapshot(sim);
  const treeEntry = snap.nearby.find((o) => o.id === tree.id);
  if (treeEntry) assert.equal(treeEntry.blocked, true);
  assert.ok(snap.nearby.every((o) => o.steps === null || Number.isInteger(o.steps)));
  const cabin = snap.nearby.find((o) => o.kind === 'cabin');
  assert.ok(cabin, 'cabin is listed');
  assert.equal(cabin.blocked, false, 'the interior is not blocked');
  assert.ok(!snap.nearby.some((o) => o.kind === 'wall'), 'walls are not listed as objects');
});

test('options list real, usable actions from where the character stands', () => {
  const sim = createSim(7);
  const bush = sim.world.objects.find((o) => o.kind === 'berries');
  sim.character.x = bush.x; sim.character.y = bush.y - 1;
  const options = buildOptions(sim);
  assert.ok(options.some((o) => o.includes(`eat ${bush.id}`)), 'eat offered beside a bush');
  assert.ok(options.some((o) => o.includes('"type":"rest"')), 'rest always offered');

  const far = createSim(7);
  far.character.x = 0; far.character.y = 39;
  const farOptions = buildOptions(far);
  assert.ok(!farOptions.some((o) => o.startsWith('eat ')), 'no eat when no bush is near');
  assert.ok(!farOptions.some((o) => o.includes('"type":"door"')), 'no door when far from the cabin');
});

test('the body says what it is doing, in words', () => {
  const sim = createSim(7);
  assert.equal(describeDoing(sim), 'standing still');
  const tree = sim.world.objects.find((o) => o.kind === 'tree');
  sim.character.x = tree.x; sim.character.y = tree.y - 1;
  applyAction(sim, { type: 'focus', target: tree.id, attr: 'bark', ticks: 5 });
  step(sim);
  assert.match(describeDoing(sim), /studying the bark of the tree/);
});

test('needs are described in words at each threshold', () => {
  const low = describeNeeds({ hunger: 0.1, energy: 0.9, comfort: 0.9 });
  assert.deepEqual(low, { hunger: 'not hungry', energy: 'rested', comfort: 'warm and at ease' });
  const high = describeNeeds({ hunger: 0.95, energy: 0.1, comfort: 0.1 });
  assert.deepEqual(high, { hunger: 'very hungry, weak', energy: 'exhausted', comfort: 'cold and unsettled' });
  assert.equal(describeNeeds({ hunger: 0.7, energy: 0.5, comfort: 0.5 }).hunger, 'hungry');
});

test('the walls block movement, and the door blocks only while it is shut', () => {
  const sim = createSim(7);
  const cabin = findObject(sim.world, 'cabin');
  const wall = sim.world.objects.find((o) => o.kind === 'wall');
  assert.equal(isBlocked(sim.world, wall.x, wall.y), true, 'a wall blocks');
  const inside = { x: cabin.x, y: cabin.y };
  const outside = { x: CABIN.x, y: CABIN.y + 3 };
  assert.equal(findPath(sim.world, outside, inside, ), null, 'no way in while the door is shut');

  applyAction(sim, { type: 'door', open: true });
  const inPath = findPath(sim.world, outside, inside);
  assert.ok(inPath && inPath.length > 0, 'the open door lets the character in');
  assert.ok(!inPath.some((p) => wall.x === p.x && wall.y === p.y));
});

test('studying something with nothing to learn about it does not crash the simulation', () => {
  const sim = createSim(7);
  const door = findObject(sim.world, 'door');
  sim.character.x = door.x; sim.character.y = door.y - 1;
  applyAction(sim, { type: 'focus', target: 'door', ticks: 5 });
  assert.equal(sim.character.focus, null);
  assert.equal(sim.character.outcomes.at(-1).result, 'there is nothing to study about that');
  assert.doesNotThrow(() => { for (let i = 0; i < 5; i++) step(sim); });
});
