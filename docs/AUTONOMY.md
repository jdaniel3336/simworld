# Autonomy: what the character controls and what the simulation controls

This document answers one question: when the character does something, who decided it?
It describes the state of the code on this branch. Update it when the boundaries change.

## The character decides

Each time the AI is asked, it chooses:

- **Which action to take**, from the options it is shown (`options` in the state). It may also send an action that is not listed; the simulation accepts any valid action type.
- **Which target**: which object to walk to, study, eat from or pick up, and which attribute to study.
- **How long**: focus ticks (1 to 60) and rest ticks (1 to 60).
- **What to think**: the `thought` field, which is shown above the character and kept as its current thought.
- **Whether to communicate**: after discovering the standing stone through observation, it may record, revise or abandon a communication intention. It chooses final words with `pray`, or stays silent. Arrival never initiates prayer.
- **Whether to wait, rest or do nothing**: `wait` and `rest` are always available.

## The simulation decides

These are fixed rules. The character can't change them by choosing differently.

- **Movement:** one tile per tick, along the shortest path over free tiles. Blocked tiles (trees, rocks, walls, a shut door, bushes) can't be entered.
- **Timing:** an action starts 2 ticks after it is chosen (`ACTION_START_DELAY`). A perception from the world arrives 3 ticks after it happens (`PERCEPTION_DELAY`).
- **Learning:** awareness grows with sustained focus, compounding, and decays slowly when unattended. Milestones at 25%, 50% and 75% are announced once each.
- **Needs:** hunger rises steadily, energy falls more quickly at night, and comfort depends on being near the cabin and on the door. Energy below 0.15 forces 30 ticks of rest, and other actions are refused until it passes.
- **Food:** a bush gives one berry per eat and regrows one berry every 120 ticks.
- **Failure:** two failed moves to the same target make the character avoid it for 60 ticks. The character is told about this, and the rule is not up to the AI.
- **Time:** a 600-tick day. Night is below 0.35 light.
- **When the AI is asked:** when something is perceived, an action finishes, a need moves by 0.1, or after 40 ticks. The character cannot ask more often than that.
- **What is perceived:** currently everything within 8 tiles, with exact numbers. This is a gap: Phase 2 replaces it with limited, direction-dependent perception.
- **Offline fallback:** if the model cannot be reached, a simple wanderer takes over, and the log says so.
- **Communication rules:** only completed stationary prayer delivers words. Discovery, intention, presence (configurable), duration, cooldown and deduplication are enforced. Physical actions and exhaustion interrupt prayer. It gives no needs reward. Words and interpretations are not verified facts.

## You decide

- **The starting world:** the seed (`createSim(7)` in the page). Changing it changes the trees, rocks and bushes.
- **What the AI is told about itself:** the system prompt in `server.js`. This is written by the project and shapes the character's identity and manner. It is the largest single influence on behaviour, and it is not the character's own choice.
- **What the AI is shown:** the state the snapshot builds. Every field the character can see is a choice made in code.
- **The model:** `OLLAMA_MODEL` and `OLLAMA_URL` on the server.
- **Replies to completed prayers:** responses are optional and delayed. Pending replies are hidden from the character until perceived. It may question or disregard them. See [Creator communication](CREATOR_COMMUNICATION.md) for configuration and evaluation.
- **Pace:** pause, and sim time versus real time, on the page.

## Open questions

- The system prompt describes who the character is, so its "free will" is bounded by our wording. Phase 5 and Phase 6 would move some of this into the character's own beliefs and goals.
- The `options` list makes some choices easy and others invisible. Options are derived from the state, so a choice not on the list is still possible but is less likely to be picked by a small model.
- Perception is currently complete. Until Phase 2, the character knows where things are, which is a large amount of control given to the simulation.
