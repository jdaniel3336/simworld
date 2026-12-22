// Pure simulation logic: world, character, awareness, action and perception queues.
// No DOM or network access, so it can be unit tested in Node.

export const GRID = 40;
export const HILL_CENTER = { x: 20, y: 18 };
export const CABIN = { x: 20, y: 17 };

// Tuning
export const BERRY_MAX = 3;           // berries on a bush when full
export const BERRY_REGROW = 120;      // ticks for one berry to grow back
import { classify, attemptKey, recordExperiment, repeatNote, noteLimitation, materialOf, EXPERIMENTS_IN_SNAPSHOT } from './experiments.js';
import { addDesire, intend, plan, markStep, change, prioritize, interruptForNeed, resumeAfterNeed,
  noteInterest, intentionsView, desiresView, interestsView, INTENTION_TYPES, HUNGER_INTERRUPT, HUNGER_RESUME, ENERGY_RESUME } from './intentions.js';

export const EXHAUSTED = 0.15;        // energy below this forces rest
export const FORCED_REST = 30;        // ticks of forced rest
export const COMFORT_RANGE = 2;       // tiles from the cabin that count as comfortable
export const DAY_LENGTH = 600;        // ticks in one day and night
export const NIGHT_BELOW = 0.35;      // light below this is night
export const NIGHT_DRAIN = 3;         // energy drains this many times faster at night

// Light from 0 (darkest) to 1 (noon). Tick 0 is noon.
export function lightAt(tick) {
  return 0.5 + 0.5 * Math.cos((2 * Math.PI * tick) / DAY_LENGTH);
}

export function isNight(tick) {
  return lightAt(tick) < NIGHT_BELOW;
}
export const AWARE_RATE = 0.02;   // growth per tick of focus: a += RATE * (1 + a)
export const AWARE_DECAY = 0.002; // decay per tick when not focused
export const ACTION_START_DELAY = 2; // ticks before an action begins
export const PERCEPTION_DELAY = 3;   // ticks before a result is perceived

// Deterministic PRNG so worlds are reproducible in tests.
export function makeRng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function elevationAt(x, y) {
  const d = Math.hypot(x - HILL_CENTER.x, (y - HILL_CENTER.y) * 1.2);
  return Math.max(0, Math.round(6 - d * 0.6));
}

export function createWorld(seed = 7) {
  const rng = makeRng(seed);
  // Ids are numbered per world, so the same seed always produces the same ids.
  let idCounter = 0;
  const nextId = (prefix) => `${prefix}${++idCounter}`;
  const tiles = [];
  for (let y = 0; y < GRID; y++) {
    const row = [];
    for (let x = 0; x < GRID; x++) row.push({ x, y, elevation: elevationAt(x, y) });
    tiles.push(row);
  }
  const objects = [];
  // A 3x3 hut: walls on the ring of tiles around the centre, with the door in the middle of the south side.
  // The centre tile is the interior. The character starts outside, just south of the door.
  objects.push({
    id: 'cabin', kind: 'cabin', x: CABIN.x, y: CABIN.y, blocks: false, doorOpen: false,
    awareness: { walls: 0, roof: 0, door: 0 },
  });
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;          // interior
      if (dx === 0 && dy === 1) continue;          // doorway, made below
      objects.push({
        id: `wall-${dx + 1}-${dy + 1}`, kind: 'wall', x: CABIN.x + dx, y: CABIN.y + dy,
        blocks: true, awareness: {},
      });
    }
  }
  objects.push({
    id: 'door', kind: 'door', x: CABIN.x, y: CABIN.y + 1, blocks: true, open: false, awareness: {},
  });
  // Scatter trees across the forest, keeping the hilltop clear.
  for (let i = 0; i < 260; i++) {
    const x = Math.floor(rng() * GRID);
    const y = Math.floor(rng() * GRID);
    if (Math.hypot(x - CABIN.x, y - CABIN.y) < 4) continue;
    if (objects.some((o) => o.x === x && o.y === y)) continue;
    objects.push({
      id: nextId('tree'), kind: 'tree', x, y, blocks: true,
      awareness: { shape: 0, bark: 0, leaves: 0, sounds: 0 },
    });
  }
  for (let i = 0; i < 40; i++) {
    const x = Math.floor(rng() * GRID);
    const y = Math.floor(rng() * GRID);
    if (Math.hypot(x - CABIN.x, y - CABIN.y) < 3) continue;
    if (objects.some((o) => o.x === x && o.y === y)) continue;
    objects.push({
      id: nextId('rock'), kind: 'rock', x, y, blocks: true,
      awareness: { shape: 0, texture: 0 },
    });
  }
  // Loose items on the ground: sticks and pine cones the character can pick up.
  for (const [name, count] of [['stick', 15], ['pine cone', 10]]) {
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rng() * GRID);
      const y = Math.floor(rng() * GRID);
      if (Math.hypot(x - CABIN.x, y - CABIN.y) < 2) continue;
      if (objects.some((o) => o.x === x && o.y === y)) continue;
      objects.push({
        id: nextId('item'), kind: 'item', name, x, y, blocks: false,
        awareness: { shape: 0 },
      });
    }
  }
  // Berry bushes: food for the character. Placed after the trees and rocks so their positions are unchanged.
  for (let i = 0; i < 25; i++) {
    const x = Math.floor(rng() * GRID);
    const y = Math.floor(rng() * GRID);
    if (Math.hypot(x - CABIN.x, y - CABIN.y) < 3) continue;
    if (objects.some((o) => o.x === x && o.y === y)) continue;
    objects.push({
      id: nextId('berry'), kind: 'berries', x, y, blocks: true,
      food: BERRY_MAX, regrow: 0,
      awareness: { shape: 0, taste: 0 },
    });
  }
  const world = { tiles, objects, size: GRID, seed };
  ensureLandmark(world);
  return world;
}

// Add to an existing world without moving/removing any saved objects or changing ids.
// Old saves lack a seed: their existing object layout provides a stable seed instead.
export function ensureLandmark(world) {
  const existing = world.objects.find((o) => o.id === 'standing-stone');
  if (existing) return existing;
  const seed = world.seed ?? world.objects.reduce((n, o) => (n + o.x * 41 + o.y * 97) >>> 0, 7);
  const rng = makeRng(seed ^ 0x51a7);
  const occupied = new Set(world.objects.map((o) => `${o.x},${o.y}`));
  const candidates = [];
  for (let y = 2; y < world.size - 2; y++) {
    for (let x = 2; x < world.size - 2; x++) {
      if (Math.hypot(x - CABIN.x, y - CABIN.y) < 10 || occupied.has(`${x},${y}`)) continue;
      let space = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!occupied.has(`${x + dx},${y + dy}`)) space++;
      }
      candidates.push({ x, y, space, order: rng() });
    }
  }
  candidates.sort((a, b) => b.space - a.space || a.order - b.order);
  const spot = candidates.find((p) => findPath(world, { x: CABIN.x, y: CABIN.y + 2 }, p));
  if (!spot) return null; // A malformed/custom fully enclosed world is preserved, never carved up.
  const stone = { id: 'standing-stone', kind: 'standing stone', x: spot.x, y: spot.y,
    blocks: false, awareness: { shape: 0, texture: 0, stillness: 0 } };
  world.objects.push(stone);
  return stone;
}

export const COMMUNICATION_DEFAULTS = Object.freeze({
  duration: 20, cooldown: 120, replyDelay: 15, discoveryThreshold: 0.75,
  requireLandmark: true,
});

export function communicationConfig(input = {}) {
  const out = { ...COMMUNICATION_DEFAULTS };
  for (const key of ['duration', 'cooldown', 'replyDelay']) {
    if (Number.isFinite(input[key])) out[key] = Math.max(key === 'cooldown' ? 0 : 1, Math.floor(input[key]));
  }
  if (Number.isFinite(input.discoveryThreshold)) out.discoveryThreshold = Math.max(0.02, Math.min(1, input.discoveryThreshold));
  if (typeof input.requireLandmark === 'boolean') out.requireLandmark = input.requireLandmark;
  return out;
}

export function createCommunication(config = {}) {
  return { config: communicationConfig(config), seen: null, discovery: null, intention: null,
    prayer: null, belief: '', lastCompletedAt: null, nextId: 1, events: [], inside: false };
}

export function atLandmark(sim) {
  const stone = findObject(sim.world, 'standing-stone');
  return !!stone && Math.abs(stone.x - sim.character.x) + Math.abs(stone.y - sim.character.y) <= 1;
}

const cleanText = (text) => typeof text === 'string' ? text.trim().slice(0, 500) : '';
const cleanStr = (text) => typeof text === 'string' ? text.trim().slice(0, 160) : '';
export const messageKey = (text) => cleanText(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');

export function setThought(sim, text) {
  const clean = cleanText(text).slice(0, 300);
  if (!clean) return;
  sim.character.thought = clean;
  const history = sim.character.thoughtHistory;
  if (history.at(-1)?.text !== clean) history.push({ tick: sim.tick, text: clean });
  if (history.length > 100) history.splice(0, history.length - 100);
}

function communicationEvent(sim, type, data = {}) {
  sim.communication.events.push({ tick: sim.tick, type, ...data });
}

export function interruptPrayer(sim, reason = 'voluntarily interrupted') {
  const comm = sim.communication;
  if (!comm.prayer) return;
  communicationEvent(sim, 'abandoned', { text: comm.prayer.text, duration: sim.tick - comm.prayer.startedAt, reason });
  comm.prayer = null;
  recordOutcome(sim, 'pray', `interrupted: ${reason}; nothing sent`);
}

function startPrayer(sim, text) {
  const comm = sim.communication, c = sim.character;
  let reason;
  if (!comm.discovery) reason = 'communication has not been discovered';
  else if (comm.prayer) reason = 'already praying';
  else if (!comm.intention) reason = 'no communication intention';
  else if (!text) reason = 'choose the final words explicitly';
  else if (comm.config.requireLandmark && !atLandmark(sim)) reason = 'not at the standing stone';
  else if (comm.lastCompletedAt !== null && sim.tick - comm.lastCompletedAt < comm.config.cooldown) reason = 'recovery interval has not elapsed';
  else if (sim.inbox.some((m) => m.kind === 'prayer' && messageKey(m.text) === messageKey(text))) reason = 'these words have already been delivered';
  if (reason) {
    recordOutcome(sim, 'pray', reason);
    communicationEvent(sim, 'rejected', { reason, text });
    return;
  }
  c.path = [];
  c.focus = null;
  c.resting = 0;
  comm.prayer = { text, startedAt: sim.tick, duration: comm.config.duration, x: c.x, y: c.y,
    intention: { ...comm.intention }, experiences: c.memory.slice(-5), outcomes: c.outcomes.slice(-5) };
  recordOutcome(sim, 'pray', 'begun; nothing sent yet');
  communicationEvent(sim, 'started', { text });
}

function updateCommunication(sim) {
  const comm = sim.communication, c = sim.character;
  const stone = findObject(sim.world, 'standing-stone');
  if (stone && !comm.seen && Math.hypot(stone.x - c.x, stone.y - c.y) <= 8) {
    comm.seen = { x: stone.x, y: stone.y, tick: sim.tick };
    queuePerception(sim, 'A distinctive standing stone sits in a quiet clearing.');
  }
  const inside = atLandmark(sim);
  if (inside && !comm.inside) communicationEvent(sim, 'visit');
  comm.inside = inside;
  const p = comm.prayer;
  if (!p) return;
  if (c.needs.energy < EXHAUSTED || c.resting > 0) return interruptPrayer(sim, 'needed rest');
  if (c.x !== p.x || c.y !== p.y || c.path.length || (comm.config.requireLandmark && !inside)) return interruptPrayer(sim, 'left the prayer position');
  if (sim.tick - p.startedAt < p.duration) return;
  const id = `prayer-${comm.nextId++}`;
  sim.inbox.push({ id, kind: 'prayer', from: 'ai', text: p.text, tick: sim.tick,
    startedAt: p.startedAt, duration: sim.tick - p.startedAt });
  remember(sim, { kind: 'prayer', source: 'experienced', prayerId: id, tick: sim.tick, text: p.text, significance: 3 });
  communicationEvent(sim, 'completed', { prayerId: id, text: p.text, duration: sim.tick - p.startedAt,
    intention: p.intention, experiences: p.experiences, outcomes: p.outcomes });
  comm.lastCompletedAt = sim.tick;
  comm.prayer = null;
  comm.intention = null;
  recordOutcome(sim, 'pray', 'completed; words sent; no reply is guaranteed');
  queuePerception(sim, 'Your communication is complete. There may or may not be a response.');
}

// A reply is visible to the observer now, but to the character only on delivery.
export function sendCreatorReply(sim, prayerId, text) {
  const prayer = sim.inbox.find((m) => m.kind === 'prayer' && m.id === prayerId);
  const clean = cleanText(text);
  if (!prayer || !clean || sim.inbox.some((m) => m.kind === 'creator_reply' && m.prayerId === prayerId)) return false;
  const id = `reply-${prayerId}`;
  const deliverAt = sim.tick + sim.communication.config.replyDelay;
  sim.inbox.push({ id, kind: 'creator_reply', from: 'user', prayerId, text: clean, tick: sim.tick, deliverAt, perceivedAt: null });
  sim.perceptionQueue.push({ deliverAt, kind: 'creator_reply', replyId: id, prayerId,
    text: `A voice from beyond, following your earlier words "${prayer.text}", says: "${clean}"` });
  return true;
}

// Only the character's experienced communications belong in its snapshot.
export function communicationSnapshot(sim) {
  const comm = sim.communication;
  const history = sim.inbox.filter((m) => m.kind === 'prayer' || (m.kind === 'creator_reply' && m.perceivedAt !== null));
  const experienced = history.slice(-12).map((m) => ({ kind: m.kind, id: m.id, prayerId: m.prayerId,
    text: m.text, tick: m.kind === 'creator_reply' ? m.perceivedAt : m.tick }));
  if (!comm.discovery) return null;
  return { discovery: comm.discovery, intention: comm.intention, interpretation: comm.belief,
    history: experienced, atLandmark: atLandmark(sim), landmark: comm.seen,
    recoveryTicks: Math.max(0, comm.config.cooldown - (sim.tick - (comm.lastCompletedAt ?? -Infinity))),
    praying: comm.prayer ? { text: comm.prayer.text, ticksRemaining: Math.max(0, comm.prayer.duration - (sim.tick - comm.prayer.startedAt)) } : null,
    rules: comm.config,
    actions: [
      { type: 'intend_communication', text: '<your intention; revises any existing intention>' },
      { type: 'abandon_communication' }, { type: 'pray', text: '<your final words>' },
      { type: 'interrupt_prayer' }, { type: 'communication_belief', text: '<your revisable interpretation, not a verified fact>' },
    ],
  };
}

export function isBlocked(world, x, y) {
  if (x < 0 || y < 0 || x >= world.size || y >= world.size) return true;
  return world.objects.some((o) => o.blocks && o.x === x && o.y === y);
}

// Breadth-first path over free tiles. Returns steps (excluding start), or null.
// If `to.allowBlocked` is set, `to` is an object tile: the path ends on a free
// tile next to it instead of entering it.
export function findPath(world, from, to) {
  const key = (x, y) => `${x},${y}`;
  const isGoal = (x, y) => (to.allowBlocked
    ? Math.abs(x - to.x) + Math.abs(y - to.y) === 1
    : x === to.x && y === to.y);
  if (isGoal(from.x, from.y) || (!to.allowBlocked && from.x === to.x && from.y === to.y)) return [];
  const prev = new Map([[key(from.x, from.y), null]]);
  const queue = [{ x: from.x, y: from.y }];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx, ny = cur.y + dy;
      const k = key(nx, ny);
      if (prev.has(k) || isBlocked(world, nx, ny)) continue;
      prev.set(k, cur);
      if (isGoal(nx, ny)) return reconstruct(prev, k, key(from.x, from.y));
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}

function reconstruct(prev, endKey, startKey) {
  const steps = [];
  let k = endKey;
  while (k !== startKey) {
    const [x, y] = k.split(',').map(Number);
    steps.unshift({ x, y });
    const p = prev.get(k);
    k = `${p.x},${p.y}`;
  }
  return steps;
}

// Awareness milestones: the text is perceived when the level is first reached.
export const MILESTONES = [
  [0.25, (attr, kind) => `You are beginning to notice the ${attr} of the ${kind}.`],
  [0.5, (attr, kind) => `You have come to understand the ${attr} of the ${kind} well.`],
  [0.75, (attr, kind) => `You are close to fully understanding the ${attr} of the ${kind}.`],
];

// Awareness: compounding growth while focused, slow decay otherwise.
export function updateAwareness(obj, attr, focused) {
  const a = obj.awareness[attr] ?? 0;
  if (focused) {
    obj.awareness[attr] = Math.min(1, a + AWARE_RATE * (1 + a));
  } else {
    obj.awareness[attr] = Math.max(0, a - AWARE_DECAY);
  }
  return obj.awareness[attr];
}

export function createCharacter() {
  return {
    x: CABIN.x, y: CABIN.y + 2,
    needs: { energy: 0.8, hunger: 0.3, comfort: 0.6 },
    inventory: [],      // names of items carried
    failures: {},       // target key -> { count, cause, until }: recent failed moves
    path: [],
    focus: null,        // { objectId, attr, ticksLeft }
    resting: 0,
    thought: 'Where am I? The air smells of pine and the cabin door is open.',
    thoughtHistory: [],
    memory: [],         // episodic: significant experiences, capped (MEMORY_LIMIT)
    outcomes: [],       // short-term: recent results of actions: { tick, action, result }
    longTerm: [],       // long-term: understandings and reflection conclusions, kept for a long time
    questions: [],      // things the character wonders about: { tick, text, open }
    reflections: [],    // recent reflections, for the developer inspector: { tick, conclusion, question, intention }
    reflection: { upTo: -1, attemptAt: -1e9 }, // last reflection covered episodes up to upTo; last attempt at attemptAt
    desires: [],        // SIM-201: things the character wants, with their source
    intentions: [],     // SIM-202/203/204: its own goals and plans, in priority order
    interests: {},      // SIM-205: kind -> how often experience drew it there
    nextDesireId: 1,
    nextIntentionId: 1,
    experiments: [],    // SIM-304: attempts and their observed results
  };
}

export function createSim(seed = 7, config = {}) {
  return {
    tick: 0,
    communication: createCommunication(config),
    world: createWorld(seed),
    character: createCharacter(),
    limitations: {},       // SIM-305: developer record of unsupported attempts, by key
    decisions: [],         // recent AI decisions: { tick, thought, actions, key }
    actionQueue: [],       // { startAt, action }
    perceptionQueue: [],   // { deliverAt, text }
    perceptions: [],       // delivered, awaiting the next decision
    inbox: [],             // { from: 'ai'|'user', text, tick }
    lastDecisionTick: -Infinity,
    log: [],
  };
}

export function enqueueAction(sim, action) {
  sim.actionQueue.push({ startAt: sim.tick + ACTION_START_DELAY, action });
}

export function queuePerception(sim, text) {
  sim.perceptionQueue.push({ deliverAt: sim.tick + PERCEPTION_DELAY, text });
}

// Episodic memory: significant experiences. Old entries are dropped past the cap.
export const MEMORY_LIMIT = 50;       // episodes kept on the character
export const MEMORY_IN_SNAPSHOT = 10; // most recent episodes shown to the AI
// Only experiences at or above this significance are kept. Routine events are never written.
// Significance: 3 = discoveries, prayers and replies; 2 = understandings and changes of plan.
export const SIGNIFICANCE_MIN = 2;

const keepLast = (list, n) => { if (list.length > n) list.splice(0, list.length - n); };

// Returns true when the experience was kept.
export function remember(sim, entry) {
  if ((entry.significance ?? 0) < SIGNIFICANCE_MIN) return false;
  const memory = sim.character.memory;
  memory.push(entry);
  keepLast(memory, MEMORY_LIMIT);
  return true;
}

// Long-term memory: understandings and reflection conclusions. Kept far longer than episodes.
export const LONG_TERM_LIMIT = 200;
export const LONG_TERM_IN_SNAPSHOT = 10;

function addLongTerm(sim, entry) {
  sim.character.longTerm.push(entry);
  keepLast(sim.character.longTerm, LONG_TERM_LIMIT);
}

// Reaching understanding writes an episode and a long-term entry.
export function understand(sim, obj, attr) {
  remember(sim, { tick: sim.tick, object: obj.id, kind: obj.kind, attr, significance: 2 });
  addLongTerm(sim, { tick: sim.tick, kind: 'understanding', object: obj.id, objectKind: obj.kind, attr });
  noteInterest(sim.character, obj.kind);
}

// Reflection: a pause to think over new significant experiences. It runs when enough new episodes
// have built up, and never more often than REFLECT_COOLDOWN ticks.
export const REFLECT_AFTER = 3;
export const REFLECT_COOLDOWN = 300;
export const REFLECTIONS_KEPT = 10;
export const QUESTIONS_KEPT = 10;

export function reflectionDue(sim) {
  const c = sim.character;
  const fresh = c.memory.filter((m) => m.tick > c.reflection.upTo).length;
  return fresh >= REFLECT_AFTER && sim.tick - c.reflection.attemptAt >= REFLECT_COOLDOWN;
}

// What the reflection step is given: new episodes, open questions and recent long-term entries.
export function reflectionInput(sim) {
  const c = sim.character;
  return {
    episodes: c.memory.filter((m) => m.tick > c.reflection.upTo).slice(-8),
    openQuestions: openQuestions(sim),
    longTerm: c.longTerm.slice(-5),
  };
}

// Marks an attempt, so a failed request also waits out the cooldown. Returns the start tick.
export function beginReflection(sim) {
  sim.character.reflection.attemptAt = sim.tick;
  return sim.tick;
}

// Records what the reflection produced. Episodes up to startedAt are now covered.
export function applyReflection(sim, result, startedAt) {
  const c = sim.character;
  const conclusion = cleanText(result?.conclusion);
  const question = cleanText(result?.question);
  const intention = cleanText(result?.intention);
  c.reflections.push({ tick: startedAt, conclusion, question, intention });
  keepLast(c.reflections, REFLECTIONS_KEPT);
  if (conclusion) addLongTerm(sim, { tick: startedAt, kind: 'reflection', text: conclusion });
  if (intention) addDesire(c, intention, startedAt, 'reflection');
  if (question) {
    c.questions.push({ tick: startedAt, text: question, open: true });
    keepLast(c.questions, QUESTIONS_KEPT);
  }
  c.reflection.upTo = startedAt;
  return !!(conclusion || question || intention);
}

export function openQuestions(sim) {
  return sim.character.questions.filter((q) => q.open).slice(-5).map((q) => q.text);
}

// Decision log: one entry per decision, kept to the most recent LOG_LIMIT.
export const LOG_LIMIT = 200;

export function logEntry(sim, entry) {
  sim.log.push(entry);
  if (sim.log.length > LOG_LIMIT) sim.log.splice(0, sim.log.length - LOG_LIMIT);
}

// Decision history: what the AI chose recently, so it can notice when it repeats itself.
export const DECISION_HISTORY = 5;
export const REPEAT_FLAG_AT = 3;   // identical decisions in a row before the AI is told

export function recordDecision(sim, thought, actions) {
  sim.decisions.push({ tick: sim.tick, thought, actions, key: JSON.stringify(actions) });
  if (sim.decisions.length > DECISION_HISTORY) sim.decisions.splice(0, sim.decisions.length - DECISION_HISTORY);
}

// How many of the latest decisions in a row chose exactly the same actions.
export function repeatRun(sim) {
  const d = sim.decisions;
  if (d.length === 0) return 0;
  let n = 1;
  while (n < d.length && d[d.length - 1 - n].key === d[d.length - 1].key) n++;
  return n;
}

// Results of recent actions, so the AI can see what happened to what it asked for.
export const OUTCOME_LIMIT = 10;

export function recordOutcome(sim, action, result) {
  const list = sim.character.outcomes;
  list.push({ tick: sim.tick, action, result });
  if (list.length > OUTCOME_LIMIT) list.splice(0, list.length - OUTCOME_LIMIT);
}

export function findObject(world, id) {
  return world.objects.find((o) => o.id === id);
}

// Resolve a target object id to a tile the character can stand next to.
// Returns a short result the AI can read: 'on the way', or why the move did not start.
export const FAILURE_LIMIT = 2;     // failed moves to the same target before it is avoided
export const FAILURE_MEMORY = 60;   // ticks a target stays avoided

function noteFailure(sim, key, cause) {
  const f = sim.character.failures[key] ?? { count: 0, cause, until: 0 };
  f.count++;
  f.cause = cause;
  if (f.count >= FAILURE_LIMIT) f.until = sim.tick + FAILURE_MEMORY;
  if (f.count === FAILURE_LIMIT) remember(sim, { tick: sim.tick, kind: 'avoided', target: key, cause, significance: 2 });
  sim.character.failures[key] = f;
  return cause;
}

// Returns a short result the AI can read: 'on the way', or why the move did not start.
function startMove(sim, action) {
  const c = sim.character;
  let target, key, blocked = false;
  if (action.target) {
    const obj = findObject(sim.world, action.target);
    if (!obj) return 'target not found';
    if (obj.id === 'standing-stone' && !sim.communication.seen) return 'target not observed';
    if (Math.abs(obj.x - c.x) + Math.abs(obj.y - c.y) <= 1) return 'already next to it';
    key = obj.id;
    target = { x: obj.x, y: obj.y, allowBlocked: true };
  } else if (Number.isFinite(action.x) && Number.isFinite(action.y)) {
    if (c.x === action.x && c.y === action.y) return 'already there';
    key = `${action.x},${action.y}`;
    blocked = isBlocked(sim.world, action.x, action.y);
    target = { x: action.x, y: action.y };
  } else {
    return 'invalid target';
  }
  const f = c.failures[key];
  if (f && f.until > sim.tick) {
    return `avoided: ${f.cause} ${f.count} times already; try something else`;
  }
  if (blocked) return noteFailure(sim, key, 'that tile is blocked');
  const path = findPath(sim.world, c, target);
  if (!path) return noteFailure(sim, key, 'no route');
  c.path = path;
  return 'on the way';
}

// Apply one queued action at its start time.
// SIM-301: objects named in an attempt, from nearby objects or from what the character carries.
// Names that do not resolve are left out; nothing is guessed.
function resolveAttemptObjects(sim, names) {
  const c = sim.character;
  const out = [];
  for (const name of names.slice(0, 3)) {
    const near = sim.world.objects.find((o) => o.id === name && o.kind !== 'wall' && o.kind !== 'door'
      && Math.abs(o.x - c.x) + Math.abs(o.y - c.y) <= 1);
    if (near) {
      const label = near.name ?? near.kind;
      const material = materialOf(label, near.kind);
      out.push({ id: near.id, label, material, hard: material === 'stone' });
    } else if (c.inventory.includes(name)) {
      const material = materialOf(name, '');
      out.push({ id: `carried:${name}`, label: name, material, hard: material === 'stone' });
    }
  }
  return out;
}

// SIM-301 to SIM-303: evaluate an attempt against the world's general rules and record the result.
function applyAttempt(sim, a) {
  const objs = resolveAttemptObjects(sim, a.objects);
  const r = classify(a, objs);
  // SIM-302: an effect changes the object itself, so later attempts and saves see it.
  if (r.effect) {
    const target = findObject(sim.world, r.effect.id);
    if (target) target.condition = r.effect.condition;
  }
  const entry = { tick: sim.tick, intention: a.intention, objects: a.objects, method: a.method,
    expected: a.expected, status: r.status, observation: r.observation, key: attemptKey(a) };
  recordExperiment(sim.character, entry);
  if (r.status === 'unsupported') noteLimitation(sim, entry);
  recordOutcome(sim, 'attempt', `${r.status}: ${r.observation}`);
}

// The character's own goals. Each result is recorded in its outcomes, so it can see what happened.
function applyIntentionAction(sim, a) {
  const c = sim.character;
  let r;
  switch (a.type) {
    case 'intend': r = intend(c, a, sim.tick); break;
    case 'plan': r = plan(c, a.id, a.steps, sim.tick); break;
    case 'step_done': r = markStep(c, a.id, a.index, sim.tick); break;
    case 'prioritize': r = prioritize(c, a.id, sim.tick); break;
    default: r = change(c, a.id, a.type, a.reason, sim.tick); break;
  }
  recordOutcome(sim, a.type, r.error ?? r.ok);
}

export function applyAction(sim, action) {
  const c = sim.character;
  // Communication controls are explicit and may also cancel an ongoing prayer.
  const comm = sim.communication;
  if (action.type === 'interrupt_prayer') { interruptPrayer(sim); return; }
  if (action.type === 'abandon_communication') {
    interruptPrayer(sim, 'intention abandoned');
    comm.intention = null;
    recordOutcome(sim, action.type, 'intention abandoned');
    return;
  }
  if (action.type === 'intend_communication' || action.type === 'communication_belief') {
    if (!comm.discovery) { recordOutcome(sim, action.type, 'communication has not been discovered'); return; }
    const text = cleanText(action.text);
    if (!text) return;
    if (action.type === 'communication_belief') comm.belief = text;
    else {
      interruptPrayer(sim, 'intention revised');
      comm.intention = { text, tick: sim.tick };
      recordOutcome(sim, action.type, 'intention recorded; nothing sent');
    }
    return;
  }
  // Intentions and plans take no time, so they are allowed even when exhausted.
  if (INTENTION_TYPES.has(action.type)) { applyIntentionAction(sim, action); return; }
  if (comm.prayer && ['move', 'focus', 'rest', 'eat', 'pick', 'drop', 'door'].includes(action.type)) interruptPrayer(sim, `chose ${action.type}`);
  // Too exhausted to do anything but rest or think.
  if (c.needs.energy < EXHAUSTED && !['rest', 'think', 'wait'].includes(action.type)) {
    recordOutcome(sim, action.type, 'too tired; resting first');
    return;
  }
  switch (action.type) {
    case 'pray':
      startPrayer(sim, cleanText(action.text));
      break;
    case 'move': {
      const label = action.target ?? `${action.x},${action.y}`;
      recordOutcome(sim, `move ${label}`, startMove(sim, action));
      break;
    }
    case 'focus': {
      const obj = findObject(sim.world, action.target);
      if (!obj) break;
      if (obj.id === 'standing-stone' && !comm.seen) { recordOutcome(sim, 'focus', 'target not observed'); break; }
      if (Object.keys(obj.awareness).length === 0) {
        recordOutcome(sim, `focus ${obj.id}`, 'there is nothing to study about that');
        break;
      }
      const attr = action.attr && obj.awareness[action.attr] !== undefined
        ? action.attr : Object.keys(obj.awareness)[0];
      c.focus = { objectId: obj.id, attr, ticksLeft: Math.max(1, Math.min(60, action.ticks ?? 10)) };
      const adjacent = Math.abs(obj.x - c.x) + Math.abs(obj.y - c.y) <= 1;
      if (!adjacent) {
        const result = startMove(sim, { target: obj.id });
        // No route to it: drop the focus rather than leave it hanging.
        if (c.path.length === 0) {
          c.focus = null;
          recordOutcome(sim, `focus ${obj.id}`, result);
        }
      }
      break;
    }
    case 'rest':
      c.resting = Math.max(1, Math.min(60, action.ticks ?? 10));
      break;
    case 'pick': {
      const obj = findObject(sim.world, action.target);
      if (!obj || obj.kind !== 'item') {
        recordOutcome(sim, 'pick', 'nothing to pick up');
      } else if (Math.abs(obj.x - c.x) + Math.abs(obj.y - c.y) > 1) {
        recordOutcome(sim, `pick ${obj.id}`, 'not next to it');
      } else {
        sim.world.objects = sim.world.objects.filter((o) => o !== obj);
        c.inventory.push(obj.name);
        recordOutcome(sim, `pick ${obj.id}`, `picked up a ${obj.name}`);
      }
      break;
    }
    case 'drop': {
      const i = c.inventory.indexOf(action.item);
      if (i < 0) {
        recordOutcome(sim, `drop ${action.item}`, 'you are not carrying that');
      } else {
        c.inventory.splice(i, 1);
        sim.world.objects.push({
          id: `dropped${sim.tick}-${sim.world.objects.length}`, kind: 'item', name: action.item,
          x: c.x, y: c.y, blocks: false, awareness: { shape: 0 },
        });
        recordOutcome(sim, `drop ${action.item}`, 'dropped it here');
      }
      break;
    }
    case 'door': {
      const cabin = findObject(sim.world, 'cabin');
      const door = findObject(sim.world, 'door');
      if (Math.abs(cabin.x - c.x) + Math.abs(cabin.y - c.y) > 2) {
        recordOutcome(sim, 'door', 'too far from the cabin');
      } else if (door && !action.open && c.x === door.x && c.y === door.y) {
        recordOutcome(sim, 'door', 'you are standing in the doorway');
      } else {
        if (door) { door.open = action.open; door.blocks = !action.open; }
        cabin.doorOpen = action.open;
        recordOutcome(sim, 'door', action.open ? 'opened the door' : 'closed the door');
      }
      break;
    }
    case 'eat': {
      const obj = findObject(sim.world, action.target);
      if (!obj || obj.kind !== 'berries') {
        recordOutcome(sim, 'eat', 'no food there');
      } else if (Math.abs(obj.x - c.x) + Math.abs(obj.y - c.y) > 1) {
        recordOutcome(sim, `eat ${obj.id}`, 'not next to it');
      } else if (obj.food <= 0) {
        recordOutcome(sim, `eat ${obj.id}`, 'already picked clean');
      } else {
        obj.food--;
        c.needs.hunger = Math.max(0, c.needs.hunger - 0.4);
        recordOutcome(sim, `eat ${obj.id}`, `ate; ${obj.food} left on the bush`);
      }
      break;
    }
    case 'attempt':
      applyAttempt(sim, action);
      break;
    case 'think':
      setThought(sim, action.text);
      break;
    default:
      break;
  }
}

// Advance one tick of the world.
export function step(sim) {
  sim.tick++;
  const c = sim.character;

  // Start queued actions whose delay has elapsed.
  const ready = sim.actionQueue.filter((q) => q.startAt <= sim.tick);
  sim.actionQueue = sim.actionQueue.filter((q) => q.startAt > sim.tick);
  for (const q of ready) applyAction(sim, q.action);

  if (sim.communication.prayer) c.path = [];

  // Movement: one tile per tick along the path.
  if (c.path.length) {
    const next = c.path.shift();
    if (!isBlocked(sim.world, next.x, next.y)) {
      c.x = next.x;
      c.y = next.y;
    } else {
      c.path = [];
    }
  }

  // Focus: awareness grows for the focused attribute only while standing in view of it.
  for (const obj of sim.world.objects) {
    const focused = c.focus && c.focus.objectId === obj.id;
    for (const attr of Object.keys(obj.awareness)) {
      const isFocus = focused && c.focus.attr === attr && c.path.length === 0
        && Math.abs(obj.x - c.x) + Math.abs(obj.y - c.y) <= 1;
      const before = obj.awareness[attr];
      updateAwareness(obj, attr, isFocus);
      if (isFocus) {
        if (obj.id === 'standing-stone' && !sim.communication.discovery && obj.awareness[attr] >= sim.communication.config.discoveryThreshold) {
          const discovery = { tick: sim.tick, object: obj.id, x: obj.x, y: obj.y,
            text: 'Sustained attention here reveals an opportunity to address words beyond the immediate surroundings. Its source and meaning are uncertain.' };
          sim.communication.discovery = discovery;
          sim.communication.seen = sim.communication.seen ?? { x: obj.x, y: obj.y, tick: sim.tick };
          remember(sim, { ...discovery, kind: 'communication_discovery', source: 'observed', significance: 3 });
          noteInterest(c, 'standing-stone');
          queuePerception(sim, discovery.text);
        }
        // Each milestone is announced once per object and attribute, the first time it is reached.
        obj.reached = obj.reached ?? {};
        for (const [level, text] of MILESTONES) {
          const key = `${attr}@${level}`;
          if (before < level && obj.awareness[attr] >= level && !obj.reached[key]) {
            obj.reached[key] = true;
            c.focus.progressed = true;
            queuePerception(sim, text(attr, obj.kind));
            if (level === 0.5) understand(sim, obj, attr);
          }
        }
      }
    }
  }
  // The focus timer only runs while standing still; walking does not use it up.
  if (c.focus && c.path.length === 0) {
    c.focus.ticksLeft--;
    if (c.focus.ticksLeft <= 0) {
      const done = c.focus;
      const obj = findObject(sim.world, done.objectId);
      c.focus = null;
      const level = obj && obj.awareness[done.attr] !== undefined ? obj.awareness[done.attr].toFixed(2) : '?';
      recordOutcome(sim, `focus ${done.objectId}`, `finished; ${done.attr} awareness is ${level}`);
      if (!done.progressed) {
        queuePerception(sim, `Nothing new came of studying the ${done.attr} of the ${obj ? obj.kind : 'thing'}.`);
      }
    }
  }

  // Exhaustion forces rest: the character stops what it was doing.
  if (c.needs.energy < EXHAUSTED && c.resting === 0) {
    interruptForNeed(c, 'exhausted', sim.tick);
    c.resting = FORCED_REST;
    c.path = [];
    c.focus = null;
    recordOutcome(sim, 'rest', 'too tired; resting');
  }

  // SIM-206: needs interrupt intentions without discarding them, and they resume when the need is met.
  if (c.resting === 0 && c.needs.energy >= ENERGY_RESUME) resumeAfterNeed(c, 'exhausted', sim.tick);
  if (c.needs.hunger >= HUNGER_INTERRUPT) interruptForNeed(c, 'hungry', sim.tick);
  else if (c.needs.hunger < HUNGER_RESUME) resumeAfterNeed(c, 'hungry', sim.tick);

  updateCommunication(sim);

  // Needs drift; resting restores energy; the cabin restores comfort.
  c.needs.hunger = Math.min(1, c.needs.hunger + 0.002);
  c.needs.energy = c.resting > 0
    ? Math.min(1, c.needs.energy + 0.01)
    : Math.max(0, c.needs.energy - 0.001 * (isNight(sim.tick) ? NIGHT_DRAIN : 1));
  const nearCabin = Math.abs(CABIN.x - c.x) + Math.abs(CABIN.y - c.y) <= COMFORT_RANGE;
  const cabinDoor = findObject(sim.world, 'cabin');
  const warm = nearCabin ? (cabinDoor && cabinDoor.doorOpen ? 0.002 : 0.005) : -0.001;
  c.needs.comfort = Math.min(1, Math.max(0, c.needs.comfort + warm));
  if (c.resting > 0) c.resting--;

  // Berry bushes grow back one berry at a time.
  for (const obj of sim.world.objects) {
    if (obj.kind === 'berries' && obj.food < BERRY_MAX) {
      obj.regrow++;
      if (obj.regrow >= BERRY_REGROW) { obj.food++; obj.regrow = 0; }
    }
  }

  // Deliver perceptions whose delay has elapsed.
  const delivered = sim.perceptionQueue.filter((p) => p.deliverAt <= sim.tick);
  sim.perceptionQueue = sim.perceptionQueue.filter((p) => p.deliverAt > sim.tick);
  for (const p of delivered) {
    sim.perceptions.push(p.text);
    if (p.kind === 'creator_reply') {
      const reply = sim.inbox.find((m) => m.id === p.replyId);
      if (reply && reply.perceivedAt === null) {
        reply.perceivedAt = sim.tick;
        remember(sim, { kind: 'creator_reply', source: 'heard', prayerId: p.prayerId, tick: sim.tick, text: reply.text, significance: 3 });
        communicationEvent(sim, 'reply_perceived', { prayerId: p.prayerId, text: reply.text });
      }
    }
  }

  return sim;
}

// Inbox: user messages arrive as perceptions after the usual delay.
export function sendUserMessage(sim, text) {
  const clean = String(text ?? '').slice(0, 500);
  sim.inbox.push({ from: 'user', text: clean, tick: sim.tick });
  queuePerception(sim, `A voice from beyond says: "${clean}"`);
}

// Needs as words, so the AI can respond to how the body feels as well as the numbers.
export function describeNeeds(needs) {
  const hunger = needs.hunger < 0.3 ? 'not hungry'
    : needs.hunger < 0.6 ? 'a little hungry'
    : needs.hunger < 0.85 ? 'hungry' : 'very hungry, weak';
  const energy = needs.energy > 0.6 ? 'rested'
    : needs.energy > 0.35 ? 'a little tired'
    : needs.energy > EXHAUSTED ? 'tired' : 'exhausted';
  const comfort = needs.comfort > 0.7 ? 'warm and at ease'
    : needs.comfort > 0.4 ? 'fairly comfortable'
    : needs.comfort > 0.2 ? 'uneasy' : 'cold and unsettled';
  return { hunger, energy, comfort };
}

// Steps to reach a tile next to the object (0 when already next to it), or null if there is no route.
function stepsTo(sim, obj) {
  const path = findPath(sim.world, sim.character, { x: obj.x, y: obj.y, allowBlocked: true });
  return path ? path.length : null;
}

// What the body is doing right now, in words.
export function describeDoing(sim) {
  const c = sim.character;
  let text;
  if (sim.communication.prayer) {
    text = `praying, ${Math.max(0, sim.communication.prayer.duration - (sim.tick - sim.communication.prayer.startedAt))} ticks remaining`;
  } else if (c.focus) {
    const obj = findObject(sim.world, c.focus.objectId);
    text = `studying the ${c.focus.attr} of the ${obj ? obj.kind : 'thing'}`;
  } else if (c.path.length > 0) {
    text = `walking, ${c.path.length} steps to go`;
  } else if (c.resting > 0) {
    text = `resting, ${c.resting} ticks left`;
  } else {
    text = 'standing still';
  }
  if (sim.actionQueue.length > 0) text += `; ${sim.actionQueue.length} action(s) about to start`;
  return text;
}

// Concrete things the character can do from where it stands. Ids are real, so the AI can copy them.
export function buildOptions(sim) {
  const c = sim.character;
  const out = [];
  const dist = (o) => Math.abs(o.x - c.x) + Math.abs(o.y - c.y);
  for (const o of sim.world.objects) {
    if (o.kind === 'wall' || o.kind === 'door') continue;
    if (Math.hypot(o.x - c.x, o.y - c.y) > 8) continue;
    const failed = c.failures[o.id];
    const avoided = failed && failed.until > sim.tick;
    if (dist(o) <= 1) {
      if (o.kind === 'berries' && o.food > 0) out.push(`eat ${o.id} (berries, ${o.food} left): {"type":"eat","target":"${o.id}"}`);
      if (o.kind === 'item') out.push(`pick up ${o.id} (${o.name}): {"type":"pick","target":"${o.id}"}`);
      const attrs = Object.keys(o.awareness);
      if (attrs.length) out.push(`study ${o.id} (${attrs.join(', ')}): {"type":"focus","target":"${o.id}","attr":"${attrs[0]}","ticks":20}`);
    } else if (!avoided && o.kind === 'berries' && o.food > 0) {
      const steps = stepsTo(sim, o);
      if (steps !== null) out.push(`walk to ${o.id} (berries, ${steps} steps): {"type":"move","target":"${o.id}"}`);
    }
  }
  const cabin = findObject(sim.world, 'cabin');
  if (Math.abs(cabin.x - c.x) + Math.abs(cabin.y - c.y) <= 2) {
    const open = findObject(sim.world, 'door')?.open ?? cabin.doorOpen;
    out.push(open ? 'close the door: {"type":"door","open":false}' : 'open the door: {"type":"door","open":true}');
  }
  for (const name of new Set(c.inventory)) out.push(`drop the ${name}: {"type":"drop","item":"${name}"}`);
  out.push('rest: {"type":"rest","ticks":10}');
  out.push('wait: {"type":"wait"}');
  return out.slice(0, 12);
}

// Build the state snapshot that the AI decides from.
export function snapshot(sim) {
  const c = sim.character;
  const near = sim.world.objects
    .filter((o) => o.kind !== 'wall' && Math.hypot(o.x - c.x, o.y - c.y) <= 8)
    .map((o) => ({
      id: o.id, kind: o.kind, x: o.x, y: o.y,
      blocked: isBlocked(sim.world, o.x, o.y),
      steps: stepsTo(sim, o),
      ...(o.food !== undefined ? { food: o.food } : {}),
      ...(o.name !== undefined ? { name: o.name } : {}),
      ...(o.doorOpen !== undefined ? { doorOpen: o.doorOpen } : {}),
      awareness: Object.fromEntries(Object.entries(o.awareness).map(([k, v]) => [k, Number(v.toFixed(2))])),
    }));
  return {
    doing: describeDoing(sim),
    feel: describeNeeds(c.needs),
    options: buildOptions(sim),
    failures: Object.entries(c.failures)
      .filter(([, f]) => f.until > sim.tick)
      .map(([target, f]) => ({ target, cause: f.cause, times: f.count, ticksLeft: f.until - sim.tick })),
    tick: sim.tick,
    position: { x: c.x, y: c.y, elevation: sim.world.tiles[c.y][c.x].elevation },
    needs: c.needs,
    thought: c.thought,
    communication: communicationSnapshot(sim),
    busy: { praying: !!sim.communication.prayer, moving: c.path.length > 0, focus: c.focus, resting: c.resting > 0 },
    perceptions: sim.perceptions.slice(-10),
    nearby: near,
    recentInbox: sim.inbox.filter((m) => !m.kind).slice(-6),
    inventory: c.inventory.slice(),
    time: {
      tick: sim.tick,
      light: Number(lightAt(sim.tick).toFixed(2)),
      night: isNight(sim.tick),
      describe: isNight(sim.tick) ? 'dark, it is night' : lightAt(sim.tick) > 0.75 ? 'bright day' : 'dusk or dawn light',
    },
    intentions: intentionsView(c),
    experiments: (c.experiments ?? []).slice(-EXPERIMENTS_IN_SNAPSHOT).map((e) => ({ tick: e.tick, method: e.method, objects: e.objects, status: e.status, observation: e.observation })),
    experimentNote: repeatNote(c),
    desires: desiresView(c),
    interests: interestsView(c),
    memory: c.memory.slice(-MEMORY_IN_SNAPSHOT),
    longTerm: c.longTerm.slice(-LONG_TERM_IN_SNAPSHOT),
    openQuestions: openQuestions(sim),
    outcomes: c.outcomes.slice(-5),
    previousDecisions: sim.decisions.slice(-3).map((d) => ({ tick: d.tick, thought: d.thought, actions: d.actions })),
    repeated: repeatRun(sim) >= REPEAT_FLAG_AT
      ? { times: repeatRun(sim), note: 'You have chosen the same actions several times in a row with nothing new. Choose something different.' }
      : null,
  };
}

// Validate an action returned by the AI. Returns a safe action or null.
const TYPES = new Set(['move', 'focus', 'rest', 'eat', 'pick', 'drop', 'door', 'think', 'wait', 'intend_communication', 'abandon_communication', 'pray', 'interrupt_prayer', 'communication_belief', 'attempt', ...INTENTION_TYPES]);
export function validateAction(a) {
  if (!a || typeof a !== 'object' || !TYPES.has(a.type)) return null;
  if (a.type === 'move') {
    if (a.target && typeof a.target === 'string') return { type: 'move', target: a.target };
    if (Number.isInteger(a.x) && Number.isInteger(a.y)) return { type: 'move', x: a.x, y: a.y };
    return null;
  }
  if (a.type === 'focus') {
    if (typeof a.target !== 'string') return null;
    return { type: 'focus', target: a.target, attr: typeof a.attr === 'string' ? a.attr : undefined, ticks: Number(a.ticks) || 10 };
  }
  if (a.type === 'rest') return { type: 'rest', ticks: Number(a.ticks) || 10 };
  if (a.type === 'pick') return typeof a.target === 'string' ? { type: 'pick', target: a.target } : null;
  if (a.type === 'drop') return typeof a.item === 'string' ? { type: 'drop', item: a.item } : null;
  if (a.type === 'door') return typeof a.open === 'boolean' ? { type: 'door', open: a.open } : null;
  if (a.type === 'eat') return typeof a.target === 'string' ? { type: 'eat', target: a.target } : null;
  if (['intend_communication', 'pray', 'communication_belief'].includes(a.type)) return cleanText(a.text) ? { type: a.type, text: cleanText(a.text) } : null;
  if (['abandon_communication', 'interrupt_prayer'].includes(a.type)) return { type: a.type };
  if (a.type === 'intend') {
    const text = cleanStr(a.text), desire = typeof a.desire === 'string' ? a.desire : null;
    if (!text && !desire) return null;
    return { type: 'intend', text, desire, steps: Array.isArray(a.steps) ? a.steps.map(cleanStr) : [] };
  }
  if (a.type === 'plan') {
    return typeof a.id === 'string' && Array.isArray(a.steps) ? { type: 'plan', id: a.id, steps: a.steps.map(cleanStr) } : null;
  }
  if (a.type === 'step_done') {
    return typeof a.id === 'string' && Number.isInteger(a.index) ? { type: 'step_done', id: a.id, index: a.index } : null;
  }
  if (['suspend', 'resume', 'complete', 'abandon'].includes(a.type)) {
    return typeof a.id === 'string' ? { type: a.type, id: a.id, reason: cleanStr(a.reason) } : null;
  }
  if (a.type === 'prioritize') return typeof a.id === 'string' ? { type: 'prioritize', id: a.id } : null;
  if (a.type === 'attempt') {
    const method = cleanStr(a.method);
    if (!method) return null;
    return { type: 'attempt', intention: cleanStr(a.intention), objects: Array.isArray(a.objects) ? a.objects.map(cleanStr).filter(Boolean).slice(0, 3) : [],
      method, expected: cleanStr(a.expected) };
  }
  if (a.type === 'think') return { type: 'think', text: String(a.text ?? '') };
  return { type: 'wait' };
}
