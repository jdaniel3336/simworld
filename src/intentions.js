// Desires, intentions, plans and interests: the character's own goals, kept between decisions.
// Pure functions over the character object, so the rules can be tested without the simulation.
// Every change is either chosen by the character (through an action) or caused by a need (SIM-206).
// Nothing here assigns a goal.

export const MAX_ACTIVE = 5;      // intentions held at once (active or suspended)
export const MAX_STEPS = 8;       // steps in one plan
export const MAX_DESIRES = 10;    // desires kept
export const MAX_FINISHED = 20;   // completed or abandoned intentions kept for history
export const HISTORY_KEPT = 10;   // events kept per intention
export const HUNGER_INTERRUPT = 0.9; // hunger at which active intentions are interrupted
export const HUNGER_RESUME = 0.5;    // hunger below which hunger-interrupted intentions resume
export const ENERGY_RESUME = 0.25;   // energy above which exhaustion-interrupted intentions resume

const isOpen = (i) => i.status === 'active' || i.status === 'suspended';
const clip = (text, n = 160) => (typeof text === 'string' ? text.trim().slice(0, n) : '');
const keepLast = (list, n) => { if (list.length > n) list.splice(0, list.length - n); };

function record(i, tick, event, reason = null) {
  i.history.push({ tick, event, reason });
  keepLast(i.history, HISTORY_KEPT);
}

function planSteps(steps) {
  return (Array.isArray(steps) ? steps : []).map((s) => clip(s, 120)).filter(Boolean)
    .slice(0, MAX_STEPS).map((text) => ({ text, done: false }));
}

function pruneFinished(c) {
  const finished = c.intentions.filter((i) => !isOpen(i));
  if (finished.length <= MAX_FINISHED) return;
  const drop = new Set(finished.slice(0, finished.length - MAX_FINISHED));
  c.intentions = c.intentions.filter((i) => !drop.has(i));
}

// SIM-201: a desire is something the character wants, with its source. Exact repeats are not stored twice.
export function addDesire(c, text, tick, source) {
  const t = clip(text);
  if (!t || c.desires.some((d) => d.text === t)) return null;
  const d = { id: `desire-${c.nextDesireId ?? 1}`, text: t, tick, source };
  c.nextDesireId = (c.nextDesireId ?? 1) + 1;
  c.desires.push(d);
  keepLast(c.desires, MAX_DESIRES);
  return d;
}

// SIM-202 / SIM-203: start an intention, from text or from one of the character's desires.
export function intend(c, a, tick) {
  if (c.intentions.filter(isOpen).length >= MAX_ACTIVE) {
    return { error: `you already hold ${MAX_ACTIVE} intentions; complete or abandon one first` };
  }
  let text = clip(a.text);
  let desire = null;
  if (!text && a.desire) {
    const d = c.desires.find((x) => x.id === a.desire);
    if (!d) return { error: 'no such desire' };
    text = d.text;
    desire = d.id;
  }
  if (!text) return { error: 'an intention needs text or a desire' };
  const i = {
    id: `intention-${c.nextIntentionId ?? 1}`, text, desire, status: 'active',
    steps: planSteps(a.steps), suspendedBy: null, reason: null, history: [],
  };
  c.nextIntentionId = (c.nextIntentionId ?? 1) + 1;
  record(i, tick, 'started');
  c.intentions.push(i);
  pruneFinished(c);
  return { ok: `intention ${i.id} started: ${i.text}` };
}

export function findIntention(c, id) {
  return c.intentions.find((i) => i.id === id) ?? null;
}

// SIM-204: revise the steps that are not done yet. Finished steps are kept.
export function plan(c, id, steps, tick) {
  const i = findIntention(c, id);
  if (!i || !isOpen(i)) return { error: 'no open intention with that id' };
  const done = i.steps.filter((s) => s.done);
  i.steps = [...done, ...planSteps(steps)].slice(0, MAX_STEPS);
  record(i, tick, 'plan revised');
  return { ok: `plan for ${i.id} now has ${i.steps.length} steps` };
}

export function markStep(c, id, index, tick) {
  const i = findIntention(c, id);
  if (!i || !isOpen(i)) return { error: 'no open intention with that id' };
  const step = i.steps[index];
  if (!step) return { error: 'no such step' };
  step.done = true;
  record(i, tick, 'step done', step.text);
  return { ok: `step ${index} of ${i.id} done` };
}

// SIM-203: the character's own changes of status. Each records a reason when one is given.
const CHANGES = {
  suspend: { from: ['active'], to: 'suspended' },
  resume: { from: ['suspended'], to: 'active' },
  complete: { from: ['active', 'suspended'], to: 'completed' },
  abandon: { from: ['active', 'suspended'], to: 'abandoned' },
};

export function change(c, id, op, reason, tick) {
  const i = findIntention(c, id);
  const rule = CHANGES[op];
  if (!i || !rule) return { error: 'no intention with that id' };
  if (!rule.from.includes(i.status)) return { error: `cannot ${op} an intention that is ${i.status}` };
  i.status = rule.to;
  i.suspendedBy = op === 'suspend' ? 'chose' : null;
  i.reason = clip(reason) || null;
  record(i, tick, rule.to, i.reason);
  pruneFinished(c);
  return { ok: `${i.id} is now ${rule.to}` };
}

// SIM-203: move an open intention to the front. The list order is the priority.
export function prioritize(c, id, tick) {
  const i = findIntention(c, id);
  if (!i || !isOpen(i)) return { error: 'no open intention with that id' };
  c.intentions = [i, ...c.intentions.filter((x) => x !== i)];
  record(i, tick, 'prioritized');
  return { ok: `${i.id} is now first` };
}

// SIM-206: a need interrupts active intentions. Nothing is discarded; each is marked with the cause.
export function interruptForNeed(c, cause, tick) {
  for (const i of c.intentions) {
    if (i.status !== 'active') continue;
    i.status = 'suspended';
    i.suspendedBy = cause;
    i.reason = `interrupted: ${cause}`;
    record(i, tick, 'suspended', cause);
  }
}

// SIM-206: only intentions suspended by that same need resume. Choices the character made stay put.
export function resumeAfterNeed(c, cause, tick) {
  for (const i of c.intentions) {
    if (i.status !== 'suspended' || i.suspendedBy !== cause) continue;
    i.status = 'active';
    i.suspendedBy = null;
    i.reason = null;
    record(i, tick, 'resumed', cause);
  }
}

// SIM-205: experience leaves a trace in interests. These are tendencies, never actions.
export function noteInterest(c, kind) {
  c.interests = c.interests ?? {};
  c.interests[kind] = (c.interests[kind] ?? 0) + 1;
}

// Views for the character's snapshot. Abandoned and completed intentions are not shown.
export function intentionsView(c) {
  return c.intentions.filter(isOpen).map((i) => ({
    id: i.id, text: i.text, status: i.status, steps: i.steps,
    suspendedBy: i.suspendedBy, reason: i.reason,
  }));
}

export function desiresView(c) {
  return c.desires.slice(-5).map((d) => ({ id: d.id, text: d.text }));
}

export function interestsView(c) {
  return Object.entries(c.interests ?? {})
    .sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([kind, weight]) => ({ kind, weight }));
}

export const INTENTION_TYPES = new Set(['intend', 'plan', 'step_done', 'suspend', 'resume', 'complete', 'abandon', 'prioritize']);
