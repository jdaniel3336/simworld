// Browser side of the AI: asks the server for a decision, validates it, and queues it.
import { snapshot, validateAction, enqueueAction, logEntry, recordDecision, setThought, reflectionInput, beginReflection, applyReflection } from './sim.js';

export const IDLE_CHECK_EVERY = 40; // ticks: ask at least this often, even when nothing has changed
export const NEED_CHANGE = 0.1;     // a need moving this much counts as a change

export function createAgent() {
  return { pending: false, lastAsk: -Infinity, lastBusy: false, lastNeeds: null, mode: 'ai', error: null };
}

// True while the character is walking, studying or resting.
export function isBusy(sim) {
  const c = sim.character;
  return !!sim.communication.prayer || c.path.length > 0 || !!c.focus || c.resting > 0;
}

// Decide only when something has changed: something perceived, an action just finished,
// a need has moved, or the fallback interval has passed. Otherwise keep the current plan.
export function shouldDecide(agent, sim) {
  if (agent.pending) return false;
  if (agent.lastAsk === -Infinity) return true;
  const c = sim.character;
  const newInfo = sim.perceptions.length > 0;
  const finished = agent.lastBusy && !isBusy(sim);
  const needMoved = agent.lastNeeds != null
    && Object.keys(c.needs).some((k) => Math.abs(c.needs[k] - agent.lastNeeds[k]) >= NEED_CHANGE);
  return newInfo || finished || needMoved || sim.tick - agent.lastAsk >= IDLE_CHECK_EVERY;
}

export async function decide(agent, sim, request = fetch) {
  agent.pending = true;
  agent.lastAsk = sim.tick;
  const state = snapshot(sim);
  // Perceptions up to here are the ones this request is about. Anything delivered
  // while we wait must survive for the next decision.
  const seen = sim.perceptions.length;
  let accepted = [];
  let offline = false;
  let message = null;
  let messageRejected = null;
  let raw = null;
  try {
    const res = await request('/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(state),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    accepted = applyDecision(sim, data);
    message = data.message ? String(data.message).slice(0, 500) : null;
    messageRejected = message ? messageRejectReason(message.trim(), accepted) : null;
    raw = typeof data.raw === 'string' ? data.raw : null;
    agent.error = null;
    agent.mode = 'ai';
  } catch (err) {
    // No key or server down: fall back to a visibly-labelled offline wanderer so the world keeps moving.
    agent.error = String(err.message || err);
    agent.mode = 'offline';
    offline = true;
    accepted = applyDecision(sim, offlinePolicy(sim));
  } finally {
    logEntry(sim, {
      tick: sim.tick,
      position: { x: sim.character.x, y: sim.character.y },
      needs: { ...sim.character.needs },
      perceptions: state.perceptions,
      thought: sim.character.thought,
      actions: accepted,
      message,
      messageRejected,
      raw,
      busy: state.busy,
      memory: state.memory,
      communication: state.communication,
      offline,
      error: offline ? agent.error : null,
    });
    recordDecision(sim, sim.character.thought, accepted);
    // Remember the state this decision was made in, so the next check can see what changed.
    agent.lastBusy = isBusy(sim);
    agent.lastNeeds = { ...sim.character.needs };
    sim.perceptions = sim.perceptions.slice(seen);
    agent.pending = false;
  }
}

// Reflect over recent experiences. The attempt is recorded first, so a failed request waits out the cooldown.
// Returns true when a reflection was applied.
export async function reflect(sim, request = fetch) {
  const startedAt = beginReflection(sim);
  try {
    const res = await request('/reflect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(reflectionInput(sim)),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return applyReflection(sim, data, startedAt);
  } catch {
    return false;
  }
}

// Kept as a diagnostic for existing evaluation consumers. No direct message can deliver.
export function messageRejectReason(text) {
  return text ? 'direct messages disabled; only a completed prayer delivers words' : null;
}

// Apply a decision from the AI or the offline policy. Returns the actions that passed validation.
export function applyDecision(sim, data) {
  if (data.thought) setThought(sim, data.thought);
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const accepted = [];
  for (const raw of actions.slice(0, 4)) {
    const a = validateAction(raw);
    if (a) {
      enqueueAction(sim, a);
      accepted.push(a);
    }
  }
  return accepted;
}

// Offline fallback: curious but simple. Used only when the server cannot reach the AI.
function offlinePolicy(sim) {
  const near = sim.world.objects
    .filter((o) => o.kind !== 'cabin' && Math.hypot(o.x - sim.character.x, o.y - sim.character.y) <= 8)
    .sort((a, b) => Math.hypot(a.x - sim.character.x, a.y - sim.character.y)
      - Math.hypot(b.x - sim.character.x, b.y - sim.character.y));
  const pick = near.find((o) => {
    const attrs = Object.keys(o.awareness);
    return attrs.some((k) => o.awareness[k] < 0.9);
  });
  if (!pick) return { thought: 'There is little left here I do not understand. I will rest.', actions: [{ type: 'rest', ticks: 10 }] };
  const attr = Object.keys(pick.awareness).find((k) => pick.awareness[k] < 0.9);
  return {
    thought: `Something about this ${pick.kind} pulls at me. I want to understand its ${attr}.`,
    actions: [{ type: 'focus', target: pick.id, attr, ticks: 20 }],
  };
}
