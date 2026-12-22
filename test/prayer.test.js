import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, createWorld, ensureLandmark, applyAction, step, snapshot, findPath, findObject,
  sendCreatorReply, enqueueAction, validateAction, EXHAUSTED, communicationConfig, messageKey } from '../src/sim.js';
import { applyDecision, isBusy } from '../src/agent.js';
import { fromSaveObject, toSaveObject } from '../src/persist.js';
import { simulatedTime } from '../src/inbox.js';

const ticks = (s, n) => { for (let i = 0; i < n; i++) step(s); };
const roundtrip = (s) => fromSaveObject(JSON.parse(JSON.stringify(toSaveObject(s))));
function discovered(config = {}) {
  const s = createSim(7, { duration: 6, cooldown: 8, replyDelay: 5, ...config });
  const stone = findObject(s.world, 'standing-stone');
  Object.assign(s.character, { x: stone.x, y: stone.y });
  step(s);
  applyAction(s, { type: 'focus', target: stone.id, attr: 'stillness', ticks: 40 });
  ticks(s, 30);
  assert.ok(s.communication.discovery);
  return s;
}
function begin(s, text = 'I wonder about the forest.') {
  applyAction(s, { type: 'intend_communication', text: 'Ask about my surroundings' });
  applyAction(s, { type: 'pray', text });
  assert.ok(s.communication.prayer);
}
function complete(s, text) {
  begin(s, text);
  ticks(s, s.communication.config.duration);
  return s.inbox.findLast((m) => m.kind === 'prayer');
}

test('landmarks are deterministic, clear, reachable and preserve all prior object ids across seeds', () => {
  const positions = new Set();
  for (let seed = 0; seed < 30; seed++) {
    const a = createWorld(seed), b = createWorld(seed);
    assert.deepEqual(a, b);
    const stone = findObject(a, 'standing-stone');
    assert.ok(stone);
    positions.add(`${stone.x},${stone.y}`);
    assert.ok(findPath(a, { x: 20, y: 18 }, stone));
    assert.equal(a.objects.filter((o) => Math.abs(o.x - stone.x) <= 1 && Math.abs(o.y - stone.y) <= 1).length, 1);
    const before = structuredClone(a.objects);
    ensureLandmark(a);
    assert.deepEqual(a.objects, before);
  }
  assert.ok(positions.size > 10);
});

test('legacy save adds only the stone, preserves history, queued perceptions, position and resources', () => {
  const s = createSim(9);
  delete s.communication;
  delete s.world.seed;
  s.world.objects = s.world.objects.filter((o) => o.id !== 'standing-stone');
  s.inbox = [{ from: 'ai', text: 'old message', tick: 2 }, { from: 'user', text: 'old reply', tick: 3 }];
  s.perceptionQueue = [{ deliverAt: 10, text: 'old delayed voice' }];
  s.character.inventory = ['pine cone'];
  const original = structuredClone(s);
  const restored = roundtrip(s);
  assert.deepEqual(s, original);
  assert.deepEqual(restored.inbox, s.inbox);
  assert.deepEqual(restored.perceptionQueue, s.perceptionQueue);
  assert.deepEqual(restored.character, s.character);
  assert.deepEqual(restored.world.objects.filter((o) => o.id !== 'standing-stone'), s.world.objects);
  assert.deepEqual(findObject(restored.world, 'standing-stone'), findObject(roundtrip(s).world, 'standing-stone'));
  assert.equal(restored.communication.intention, null);
});

test('adding a stone preserves depleted resources and accumulated awareness', () => {
  const world = createWorld(7);
  world.objects = world.objects.filter((o) => o.id !== 'standing-stone');
  const bush = world.objects.find((o) => o.kind === 'berries');
  bush.food = 0; bush.regrow = 99; bush.awareness.taste = 0.64;
  const before = structuredClone(world.objects);
  ensureLandmark(world);
  assert.deepEqual(world.objects.filter((o) => o.id !== 'standing-stone'), before);
});

test('purpose is absent before physical observation; guessing id cannot remotely discover it', () => {
  const s = createSim();
  assert.equal(snapshot(s).communication, null);
  assert.equal(snapshot(s).nearby.some((o) => o.id === 'standing-stone'), false);
  applyAction(s, { type: 'focus', target: 'standing-stone', attr: 'stillness', ticks: 60 });
  applyAction(s, { type: 'pray', text: 'hello' });
  ticks(s, 60);
  assert.equal(s.communication.discovery, null);
  assert.equal(s.inbox.length, 0);
});

test('observation reveals capability once; discovery survives decay, leaving and reload', () => {
  const s = discovered();
  assert.equal(s.character.memory.filter((m) => m.kind === 'communication_discovery').length, 1);
  s.character.focus = null;
  ticks(s, 400);
  const restored = roundtrip(s);
  assert.deepEqual(restored.communication.discovery, s.communication.discovery);
  assert.ok(snapshot(restored).communication.actions.some((a) => a.type === 'pray'));
  assert.equal(restored.inbox.length, 0);
});

test('distant or moving focus cannot increase landmark awareness', () => {
  const s = discovered();
  const stone = findObject(s.world, 'standing-stone');
  stone.awareness.shape = 0;
  s.character.x = 20; s.character.y = 18;
  s.character.path = [];
  s.character.focus = { objectId: stone.id, attr: 'shape', ticksLeft: 20 };
  ticks(s, 10);
  assert.equal(stone.awareness.shape, 0);
});

test('intentions persist, can change and be abandoned, and never auto-send', () => {
  let s = discovered();
  applyAction(s, { type: 'intend_communication', text: 'Something I saw' });
  s = roundtrip(s);
  ticks(s, 10);
  assert.equal(s.communication.intention.text, 'Something I saw');
  assert.equal(s.inbox.length, 0);
  applyAction(s, { type: 'intend_communication', text: 'A different question' });
  assert.equal(s.communication.intention.text, 'A different question');
  applyAction(s, { type: 'abandon_communication' });
  assert.equal(s.communication.intention, null);
  assert.equal(s.inbox.length, 0);
});

test('legacy fields, direct actions and saved queued say cannot bypass completed prayer', () => {
  let s = createSim();
  s.inbox.push({ from: 'ai', text: 'preserved', tick: 0 });
  applyDecision(s, { thought: 'private', message: 'leak', message_user: 'leak', actions: [{ type: 'say', text: 'leak' }, { type: 'message_user', text: 'leak' }] });
  applyAction(s, { type: 'say', text: 'leak' });
  enqueueAction(s, { type: 'say', text: 'old queued message' });
  s = roundtrip(s); ticks(s, 5);
  assert.deepEqual(s.inbox.map((m) => m.text), ['preserved']);
  assert.equal(s.character.thoughtHistory.at(-1).text, 'private');
  assert.equal(validateAction({ type: 'message_user', text: 'x' }), null);
  assert.equal(validateAction({ type: 'pray', text: '   ' }), null);
});

test('prayer requires discovery, intention, explicit final words and presence', () => {
  const s = discovered();
  applyAction(s, { type: 'pray', text: 'hello' });
  assert.match(s.character.outcomes.at(-1).result, /no communication intention/);
  applyAction(s, { type: 'intend_communication', text: 'question' });
  applyAction(s, { type: 'pray' });
  assert.match(s.character.outcomes.at(-1).result, /final words/);
  s.character.x = 20; s.character.y = 18;
  applyAction(s, { type: 'pray', text: 'hello' });
  assert.match(s.character.outcomes.at(-1).result, /not at/);
  assert.equal(s.inbox.length, 0);
});

test('prayer clears competing activity, stays stationary, consumes full time and gives no need reward', () => {
  const s = discovered();
  const x = s.character.x, y = s.character.y;
  s.character.path = [{ x: x + 1, y }]; s.character.resting = 10;
  begin(s, 'Final words different from intention');
  assert.equal(isBusy(s), true);
  assert.equal(s.character.focus, null);
  assert.equal(s.character.resting, 0);
  const energy = s.character.needs.energy, hunger = s.character.needs.hunger;
  ticks(s, 5);
  assert.equal(s.inbox.length, 0);
  step(s);
  assert.equal(s.character.x, x); assert.equal(s.character.y, y);
  assert.equal(s.inbox.length, 1); assert.equal(s.inbox[0].duration, 6);
  assert.equal(s.inbox[0].text, 'Final words different from intention');
  assert.ok(s.character.needs.energy < energy); assert.ok(s.character.needs.hunger > hunger);
  assert.equal(s.communication.intention, null);
  ticks(s, 20); assert.equal(s.inbox.length, 1);
});

test('voluntary, physical and exhaustion interruptions send nothing and retain intention', () => {
  for (const action of [{ type: 'interrupt_prayer' }, { type: 'move', x: 20, y: 18 }, { type: 'rest', ticks: 3 }, { type: 'focus', target: 'standing-stone', ticks: 3 }]) {
    const s = discovered(); begin(s); ticks(s, 2); applyAction(s, action); ticks(s, 10);
    assert.equal(s.inbox.length, 0); assert.ok(s.communication.intention);
    assert.ok(s.communication.events.some((e) => e.type === 'abandoned'));
  }
  const s = discovered(); begin(s); s.character.needs.energy = EXHAUSTED - 0.01; step(s);
  assert.equal(s.inbox.length, 0); assert.equal(s.communication.prayer, null);
});

test('same-tick action batches cannot pray while moving or rest and pray together', () => {
  const s = discovered();
  applyDecision(s, { actions: [{ type: 'intend_communication', text: 'question' }, { type: 'pray', text: 'question' }, { type: 'move', x: 20, y: 18 }] });
  ticks(s, 20);
  assert.equal(s.inbox.length, 0);
  assert.equal(s.communication.prayer, null);
});

test('revision or abandonment during prayer cancels delivery; thoughts and waiting do not', () => {
  for (const action of [{ type: 'intend_communication', text: 'changed' }, { type: 'abandon_communication' }]) {
    const s = discovered(); begin(s); applyAction(s, action); ticks(s, 10);
    assert.equal(s.inbox.length, 0);
  }
  const s = discovered(); begin(s); applyAction(s, { type: 'think', text: 'still thinking' }); applyAction(s, { type: 'wait' }); ticks(s, 6);
  assert.equal(s.inbox.length, 1);
});

test('active prayer resumes after reload with exactly one completion and no timer reset', () => {
  let s = discovered(); begin(s); ticks(s, 3);
  s = roundtrip(s); ticks(s, 2); assert.equal(s.inbox.length, 0);
  step(s); assert.equal(s.inbox.length, 1);
  s = roundtrip(s); ticks(s, 20); assert.equal(s.inbox.length, 1);
});

test('cooldown and lifetime normalized dedup survive reload and intervening prayers', () => {
  let s = discovered(); complete(s, 'Hello  forest');
  applyAction(s, { type: 'intend_communication', text: 'again' });
  applyAction(s, { type: 'pray', text: 'other' });
  assert.match(s.character.outcomes.at(-1).result, /recovery/);
  ticks(s, 8); complete(s, 'Another thought'); ticks(s, 8);
  s = roundtrip(s);
  applyAction(s, { type: 'intend_communication', text: 'again' });
  applyAction(s, { type: 'pray', text: ' HELLO\nforest ' });
  assert.match(s.character.outcomes.at(-1).result, /already been delivered/);
  assert.equal(s.inbox.length, 2);
  assert.equal(messageKey(' Ａ  B '), 'a b');
});

test('replies are linked, delayed, deduplicated and hidden from snapshot until perceived, including reload', () => {
  let s = discovered(); const p = complete(s, 'Can you hear me?');
  assert.equal(sendCreatorReply(s, 'missing', 'no'), false);
  assert.equal(sendCreatorReply(s, p.id, ' '), false);
  assert.equal(sendCreatorReply(s, p.id, 'Yes, a voice'), true);
  assert.equal(sendCreatorReply(s, p.id, 'duplicate click'), false);
  assert.equal(JSON.stringify(snapshot(s)).includes('Yes, a voice'), false);
  assert.equal(s.character.memory.some((m) => m.kind === 'creator_reply'), false);
  ticks(s, 2); s = roundtrip(s); ticks(s, 2);
  assert.equal(JSON.stringify(snapshot(s)).includes('Yes, a voice'), false);
  step(s);
  assert.ok(JSON.stringify(snapshot(s)).includes('Yes, a voice'));
  const memory = s.character.memory.find((m) => m.kind === 'creator_reply');
  assert.equal(memory.prayerId, p.id); assert.equal(memory.source, 'heard');
  assert.ok(s.perceptions.some((t) => t.includes('A voice from beyond')));
  ticks(s, 20); assert.equal(s.inbox.filter((m) => m.kind === 'prayer').length, 1);
});

test('recall survives the episodic memory cap; beliefs remain separate, editable interpretations', () => {
  let s = discovered(); complete(s, 'Unanswered words');
  s.character.memory = [];
  applyAction(s, { type: 'communication_belief', text: 'Perhaps it is the wind' });
  s = roundtrip(s);
  assert.equal(snapshot(s).communication.history[0].text, 'Unanswered words');
  assert.equal(snapshot(s).communication.interpretation, 'Perhaps it is the wind');
  applyAction(s, { type: 'communication_belief', text: 'I am unsure now' });
  assert.equal(snapshot(s).communication.interpretation, 'I am unsure now');
  assert.equal(s.inbox.length, 1);
});

test('configuration is bounded; location requirement is optional but discovery and intention are not', () => {
  assert.deepEqual(communicationConfig({ duration: -1, cooldown: -1, replyDelay: 0, discoveryThreshold: 5 }),
    { duration: 1, cooldown: 0, replyDelay: 1, discoveryThreshold: 1, requireLandmark: true });
  const s = discovered({ requireLandmark: false });
  s.character.x = 20; s.character.y = 18;
  complete(s, 'From the cabin'); assert.equal(s.inbox.length, 1);
});

test('inbox time reflects the existing noon-start clock and day boundaries', () => {
  assert.equal(simulatedTime(0), 'Day 1 · 12:00');
  assert.equal(simulatedTime(300), 'Day 1 · 00:00');
  assert.equal(simulatedTime(600), 'Day 2 · 12:00');
});


test('pre-stabilization saves with no physical door still load, render snapshots and accept door actions', () => {
  const previous = createSim(7);
  previous.world.objects = previous.world.objects.filter((o) => !['wall', 'door', 'standing stone'].includes(o.kind));
  findObject(previous.world, 'cabin').blocks = true;
  previous.character.y = 18;
  delete previous.character.failures;
  delete previous.communication;
  delete previous.world.seed;
  previous.inbox.push({ from: 'ai', text: 'From the old world', tick: 0 });
  const restored = roundtrip(previous);
  assert.deepEqual(restored.world.objects.filter((o) => o.id !== 'standing-stone'), previous.world.objects);
  assert.doesNotThrow(() => snapshot(restored));
  applyAction(restored, { type: 'door', open: true });
  assert.equal(findObject(restored.world, 'cabin').doorOpen, true);
  ticks(restored, 10);
  assert.equal(restored.inbox[0].text, 'From the old world');
});

test('normal travel, observation, leaving and returning never send without a separate prayer', () => {
  const s = createSim(7, { duration: 6 });
  const stone = findObject(s.world, 'standing-stone');
  applyAction(s, { type: 'move', x: stone.x + 1, y: stone.y });
  ticks(s, 60);
  assert.ok(s.communication.seen);
  assert.equal(s.communication.discovery, null);
  applyAction(s, { type: 'focus', target: stone.id, attr: 'shape', ticks: 30 });
  ticks(s, 30);
  assert.ok(s.communication.discovery);
  applyAction(s, { type: 'intend_communication', text: 'Remember this place' });
  applyAction(s, { type: 'move', x: 20, y: 19 });
  ticks(s, 60);
  applyAction(s, { type: 'move', target: stone.id });
  ticks(s, 60);
  assert.equal(s.inbox.length, 0);
  assert.equal(s.communication.intention.text, 'Remember this place');
  applyAction(s, { type: 'pray', text: 'I returned to this quiet place.' });
  ticks(s, 6);
  assert.equal(s.inbox.filter((m) => m.kind === 'prayer').length, 1);
});
