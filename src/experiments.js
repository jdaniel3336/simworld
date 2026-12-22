// Experiments: the character describes an interaction, and the world's general rules say what happens.
// Pure functions. No rule here is written for one invention; rules match on method words and on the
// general properties of the objects (material, hardness). Results are observations, never explanations.

export const EXPERIMENTS_KEPT = 30;   // experiments kept on the character
export const EXPERIMENTS_IN_SNAPSHOT = 5;
export const REPEAT_NOTE_AT = 3;      // same attempt this many times in a row with no success: note it

const SCRAPE = /\b(scrape|scratch|rub|grind|carve|cut|hollow|split|chip)\b/i;
const COMBINE = /\b(tie|bind|combine|join|mix|attach|fit)\b/i;

// Material from the name first, then from the object kind. Hard means stone-like.
export function materialOf(label, kind) {
  const text = `${label ?? ''} ${kind ?? ''}`;
  if (/stick|branch|log|wood|tree|bark/i.test(text)) return 'wood';
  if (/stone|rock|boulder/i.test(text)) return 'stone';
  if (/cone|berr|leaf|moss/i.test(text)) return 'plant';
  return 'other';
}

// Normalised key for an attempt: the same objects and method give the same key.
export function attemptKey(a) {
  const objects = (a.objects ?? []).map((o) => String(o).toLowerCase().trim()).sort().join('+');
  const method = String(a.method ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return `${objects}|${method}`;
}

// Decide what happened. objs are resolved objects: { id, label, material, hard }.
// Returns { status, observation, effect? } where effect = { id, condition } changes an object.
export function classify(a, objs) {
  if (objs.length === 0) {
    return { status: 'failed', observation: 'There is nothing within reach to do that with.' };
  }
  const text = `${a.method ?? ''} ${a.intention ?? ''}`;
  if (SCRAPE.test(text)) {
    const wood = objs.find((o) => o.material === 'wood');
    const tool = objs.find((o) => o.hard && o !== wood);
    if (wood && tool) {
      return {
        status: 'partial',
        observation: `Working the ${wood.label} with the ${tool.label} left fine marks on it, but its shape did not change.`,
        effect: { id: wood.id, condition: 'scraped' },
      };
    }
    if (wood) {
      return { status: 'failed', observation: `Nothing hard enough was used on the ${wood.label}, and it is unchanged.` };
    }
  }
  if (COMBINE.test(text) && objs.length >= 2) {
    return { status: 'unsupported', observation: `The ${objs[0].label} and the ${objs[1].label} did not hold together.` };
  }
  return { status: 'unsupported', observation: 'Nothing noticeable came of it.' };
}

// SIM-304: experiment memory, capped, kept with the character.
export function recordExperiment(c, entry) {
  c.experiments = c.experiments ?? [];
  c.experiments.push(entry);
  if (c.experiments.length > EXPERIMENTS_KEPT) c.experiments.splice(0, c.experiments.length - EXPERIMENTS_KEPT);
}

// SIM-306: a note, not a block. It appears when the latest attempts repeat with no success.
export function repeatNote(c) {
  const list = c.experiments ?? [];
  const last = list[list.length - 1];
  if (!last) return null;
  let run = 0;
  for (let i = list.length - 1; i >= 0 && list[i].key === last.key; i--) {
    if (list[i].status === 'successful') return null;
    run++;
  }
  if (run < REPEAT_NOTE_AT) return null;
  return { times: run, method: last.method, note: `You have tried this same method ${run} times with no success. You may try something else, or repeat it on purpose.` };
}

// SIM-305: developer record of unsupported attempts, by key. Not part of the character's view.
export function noteLimitation(sim, entry) {
  sim.limitations = sim.limitations ?? {};
  const l = sim.limitations[entry.key] ?? { key: entry.key, count: 0, firstTick: entry.tick, lastTick: entry.tick, observation: entry.observation };
  l.count++;
  l.lastTick = entry.tick;
  sim.limitations[entry.key] = l;
}

export function recurringLimitations(sim) {
  return Object.values(sim.limitations ?? {}).filter((l) => l.count >= 2).sort((a, b) => b.count - a.count);
}

export const EXPERIMENT_TYPE = 'attempt';
