// Browser side of the AI: asks the server for a decision, validates it, and queues it.
import { snapshot, validateAction, enqueueAction, logEntry, recordDecision } from './sim.js';

export const IDLE_CHECK_EVERY = 40; // ticks: ask at least this often, even when nothing has changed
export const NEED_CHANGE = 0.1;     // a need moving this much counts as a change

export function createAgent() {
  return { pending: false, lastAsk: -Infinity, lastBusy: false, lastNeeds: null, mode: 'ai', error: null };
}

// True while the character is walking, studying or resting.
export function isBusy(sim) {
  const c = sim.character;
  return c.path.length > 0 || !!c.focus || c.resting > 0;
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
  let messageRejected = null;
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

// Words in a message that claim the character did or is doing something, and the action types that would
// make the claim true. A message that claims an action the decision did not include is not sent.
const CLAIMS = [
  [/\b(eat|eating|ate|berry|berries)\b/i, ['eat'], 'eating'],
  [/\b(walk|walking|walked|head|heading|headed|going|went|move|moving|moved|approach|approaching)\b/i, ['move'], 'moving'],
  [/\b(check|checking|checked|study|studying|studied|examine|examining|look|looking|looked|watch|watching)\b/i, ['focus', 'move'], 'looking or studying'],
  [/\b(open|opening|opened|close|closing|closed)\s+the\s+door\b/i, ['door'], 'opening or closing the door'],
  [/\b(pick|picking|picked)\s+(up\s+)?/i, ['pick'], 'picking something up'],
  [/\b(drop|dropping|dropped|put down)\b/i, ['drop'], 'putting something down'],
  [/\b(rest|resting|rested|sleep|sleeping|slept)\b/i, ['rest'], 'resting'],
];

// Why a message cannot be sent with these actions, or null if it can.
export function messageRejectReason(text, accepted) {
  if (!text) return null;
  const types = new Set(accepted.map((a) => a.type));
  for (const [re, ok, what] of CLAIMS) {
    const m = text.match(re);
    if (m && !ok.some((t) => types.has(t))) {
      return `the message says "${m[0]}" (${what}), but the decision did not include that action`;
    }
  }
  return null;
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
  // The AI's message reaches the outside voice straight away, unless it is empty, repeats the last one,
  // or claims an action that this decision did not include.
  const text = data.message ? String(data.message).slice(0, 500).trim() : '';
  const lastAi = [...sim.inbox].reverse().find((m) => m.from === 'ai');
  if (text && !messageRejectReason(text, accepted) && (!lastAi || lastAi.text !== text)) {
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
