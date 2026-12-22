// Browser side of the AI: asks the server for a decision, validates it, and queues it.
import { snapshot, validateAction, enqueueAction, logEntry, recordDecision } from './sim.js';

const DECIDE_EVERY = 5; // ticks between decisions when nothing new has happened

export function createAgent() {
  return { pending: false, lastAsk: -Infinity, mode: 'ai', error: null };
}

// Decide when: idle, or something new was perceived, or enough ticks have passed.
export function shouldDecide(agent, sim) {
  if (agent.pending) return false;
  const c = sim.character;
  const idle = c.path.length === 0 && !c.focus && c.resting === 0 && sim.actionQueue.length === 0;
  const newInfo = sim.perceptions.length > 0;
  return idle || newInfo || sim.tick - agent.lastAsk >= DECIDE_EVERY;
}

export async function decide(agent, sim) {
  agent.pending = true;
  agent.lastAsk = sim.tick;
  const state = snapshot(sim);
  // Perceptions up to here are the ones this request is about. Anything delivered
  // while we wait must survive for the next decision.
  const seen = sim.perceptions.length;
  let accepted = [];
  let offline = false;
  let message = null;
  let raw = null;
  try {
    const res = await fetch('/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(state),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    accepted = applyDecision(sim, data);
    message = data.message ? String(data.message).slice(0, 500) : null;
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
      raw,
      busy: state.busy,
      memory: state.memory,
      offline,
      error: offline ? agent.error : null,
    });
    recordDecision(sim, sim.character.thought, accepted);
    sim.perceptions = sim.perceptions.slice(seen);
    agent.pending = false;
  }
}

// Apply a decision from the AI or the offline policy. Returns the actions that passed validation.
export function applyDecision(sim, data) {
  if (data.thought) sim.character.thought = String(data.thought).slice(0, 300);
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const accepted = [];
  for (const raw of actions.slice(0, 4)) {
    const a = validateAction(raw);
    if (a) {
      enqueueAction(sim, a);
      accepted.push(a);
    }
  }
  // The AI's message reaches the outside voice straight away, unless it is empty or repeats the last one.
  const text = data.message ? String(data.message).slice(0, 500).trim() : '';
  const lastAi = [...sim.inbox].reverse().find((m) => m.from === 'ai');
  if (text && (!lastAi || lastAi.text !== text)) {
    sim.inbox.push({ from: 'ai', text, tick: sim.tick });
  }
  return accepted;
}

// Offline fallback: curious but simple. Used only when the server cannot reach the AI.
function offlinePolicy(sim) {
  const near = sim.world.objects
    .filter((o) => o.kind !== 'cabin')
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
