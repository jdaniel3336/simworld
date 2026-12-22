// Save and load the simulation. Pure functions: no storage access here, so they can be tested in Node.
// The page decides where the JSON lives (localStorage) and when to write it.
import { createSim, createCommunication, communicationConfig, ensureLandmark } from './sim.js';

// Keep version 1: additive fields are migrated so existing worlds and inboxes survive.
export const SAVE_VERSION = 1;

// Wrap a sim for storage. JSON.stringify turns -Infinity into null, so fromSaveObject restores it.
export function toSaveObject(sim) {
  return { version: SAVE_VERSION, savedAt: Date.now(), sim };
}

// Rebuild a sim from a parsed save. Returns null when the save is missing, from another
// version, or does not have the parts a sim needs, so the caller can start fresh.
export function fromSaveObject(save) {
  if (!save || typeof save !== 'object' || save.version !== SAVE_VERSION) return null;
  const s = save.sim;
  if (!s || typeof s !== 'object') return null;
  if (!Number.isFinite(s.tick)) return null;
  if (!s.world || !Array.isArray(s.world.tiles) || !Array.isArray(s.world.objects)) return null;
  const c = s.character;
  if (!c || !Number.isInteger(c.x) || !Number.isInteger(c.y) || !c.needs || !Array.isArray(c.path)) return null;
  for (const key of ['actionQueue', 'perceptionQueue', 'perceptions', 'inbox', 'log']) {
    if (!Array.isArray(s[key])) return null;
  }
  // Clone before migration; callers may retain the parsed save for comparison/recovery.
  const world = structuredClone(s.world);
  ensureLandmark(world);
  const communication = { ...createCommunication(), ...structuredClone(s.communication ?? {}) };
  communication.config = communicationConfig(communication.config);
  return {
    ...s,
    world,
    communication,
    // Saves from before a field existed get an empty value, so the snapshot never sees undefined.
    character: {
      ...c,
      thoughtHistory: Array.isArray(c.thoughtHistory) ? c.thoughtHistory : [{ tick: s.tick, text: c.thought ?? '' }],
      memory: Array.isArray(c.memory) ? c.memory : [],
      outcomes: Array.isArray(c.outcomes) ? c.outcomes : [],
      inventory: Array.isArray(c.inventory) ? c.inventory : [],
      failures: c.failures && typeof c.failures === 'object' ? c.failures : {},
      longTerm: Array.isArray(c.longTerm) ? c.longTerm : [],
      questions: Array.isArray(c.questions) ? c.questions : [],
      reflections: Array.isArray(c.reflections) ? c.reflections : [],
      reflection: c.reflection && typeof c.reflection === 'object'
        ? { upTo: Number.isFinite(c.reflection.upTo) ? c.reflection.upTo : -1, attemptAt: Number.isFinite(c.reflection.attemptAt) ? c.reflection.attemptAt : -1e9 }
        : { upTo: -1, attemptAt: -1e9 },
    },
    decisions: Array.isArray(s.decisions) ? s.decisions : [],
    lastDecisionTick: s.lastDecisionTick == null ? -Infinity : s.lastDecisionTick,
  };
}

// Load a sim from a JSON string, or start a fresh one when there is nothing usable.
export function loadOrCreate(json, seed = 7) {
  if (typeof json !== 'string') return createSim(seed);
  try {
    return fromSaveObject(JSON.parse(json)) ?? createSim(seed);
  } catch {
    return createSim(seed);
  }
}
