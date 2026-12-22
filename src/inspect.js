// Developer view of the character's cognitive state. Reads the simulation only; it is never
// sent to the model. The character's own snapshot (snapshot in sim.js) stays separate.
import { reflectionDue, openQuestions, MEMORY_LIMIT, LONG_TERM_LIMIT } from './sim.js';
import { recurringLimitations } from './experiments.js';

export function inspect(sim) {
  const c = sim.character;
  return {
    tick: sim.tick,
    layers: {
      shortTerm: { label: 'latest action results', items: c.outcomes.slice(-5) },
      episodic: { label: `significant experiences (max ${MEMORY_LIMIT})`, count: c.memory.length, items: c.memory.slice(-10) },
      longTerm: { label: `understandings and conclusions (max ${LONG_TERM_LIMIT})`, count: c.longTerm.length, items: c.longTerm.slice(-10) },
    },
    openQuestions: openQuestions(sim),
    reflections: c.reflections.slice(-5),
    reflection: { ...c.reflection, due: reflectionDue(sim) },
    beliefs: sim.communication.belief || null,
    desires: c.desires.slice(-10),
    intentions: c.intentions.slice(0, 10),
    interests: c.interests,
    experiments: (c.experiments ?? []).slice(-10),
    recurringLimitations: recurringLimitations(sim),
    recentDecisions: sim.decisions.slice(-5),
  };
}
