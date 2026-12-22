# Creator communication

Internal thoughts stay in the observer panel and decision log. Legacy `message`, `message_user` and `say` never deliver new inbox messages. Old inbox entries remain unchanged and are labelled earlier messages.

A seeded standing stone is added in an accessible empty clearing. Generation uses a separate random stream after ordinary objects, preserving their ids and placement. A world saved without a seed uses its existing object layout to select a stable location. Migration adds the stone without removing objects or regenerating the world; fully enclosed custom worlds are preserved rather than carved open.

The character sees the stone only within normal observation range. Adjacent, stationary focus on an observable attribute eventually reveals a communication opportunity. Before discovery, the prompt and state expose no prayer action or landmark purpose. Discovery persists despite awareness decay. It does not establish religious beliefs or imply an obligation to use the stone.

## Voluntary actions

- `intend_communication` with `text`: record or revise a persistent intention. Revising while praying interrupts it.
- `abandon_communication`: clear the intention and interrupt any prayer.
- `pray` with `text`: explicitly choose final words. Requires discovery, a saved intention, location when required, and an elapsed cooldown. Starting clears movement, focus and rest.
- `interrupt_prayer`: stop without sending; the intention remains available for reconsideration.
- `communication_belief` with `text`: replace a subjective interpretation. It is never treated as a verified observation.

Any physical action or exhaustion interrupts prayer. Thinking or waiting does not. Completion after the full duration delivers once, records experienced memory, consumes the intention and starts cooldown. Prayer gives no needs reward. Matching uses Unicode normalization, collapsed whitespace and lowercase across all completed prayers; it is exact normalized deduplication, not semantic judgment or censorship.

## Replies and memory

Each completed prayer can receive one optional creator reply from its inbox entry. It enters the perception queue, survives reload and stays hidden from all character snapshot fields until delivered. Its memory is marked heard and linked to the prayer. The character may interpret or disregard it. No response is a valid experience; there is no automatic conversational loop or observer-presence signal.

Prayers and perceived replies remain available as recent communication history even after ordinary episodic memories are capped. The inbox retains the full history. Thought history retains 100 entries. Evaluation events include visits, starts, interruptions, rejections, completions with recent experience context, and perceived replies.

## Configuration

`createSim(seed, config)` accepts the following values. They are saved under `communication.config`, so existing saves retain their settings. There are no new settings in the everyday UI.

| Field | Default | Meaning |
| --- | --- | --- |
| `duration` | 20 | Full stationary ticks before completion; minimum 1 |
| `cooldown` | 120 | Ticks after completion before another prayer; minimum 0 |
| `replyDelay` | 15 | Ticks before a creator reply is perceived; minimum 1 |
| `discoveryThreshold` | 0.75 | Focused attribute awareness required; bounded 0.02–1 |
| `requireLandmark` | true | Require presence on or cardinally adjacent to the stone |

Save version 1 and the existing browser storage key are retained. The full world, inbox, queued perceptions and inventory survive migration. Pending legacy `say` actions become harmless no-ops. Older cabin layouts are retained and remain compatible with door actions and snapshots.

## Autonomous evaluation

Start a separate server, then run:

```sh
PORT=8788 npm start
node scripts/eval-prayer.mjs --url http://localhost:8788 --days 7 --seed 7 --mode live --output /path/to/prayer-evaluation.json
node scripts/eval-prayer.mjs --days 7 --seed 7 --mode offline --output /path/to/prayer-evaluation-offline.json
```

The harness uses the production decision loop for two matched worlds: no replies, and optional automatic acknowledgements after completed prayers. Neither character is told to visit or pray. Identical snapshots at a tick share one model sample; after divergence each gets its own decision. This controls random sampling before the intervention while reducing duplicate requests. Both worlds run at least seven days. Checkpoints distinguish partial from complete runs and count model versus fallback decisions.

The report records visits, completed and abandoned prayers, repeated attempts, duplicate deliveries, perceived replies and the recent memories/outcomes associated with each prayer. Context supports manual assessment of relevance; it is not a claim that the character's words are grounded or meaningful. No prayer is valid and means the reply intervention was not exercised. One seed cannot establish general behavior. Headless time waits for decisions, unlike the browser's continuously advancing clock.

Run `npm test` for migration, discovery boundaries, interruption, timing, deduplication, cooldown, memory and delayed-reply regression coverage. Browser verification should use an isolated origin and controlled test save to avoid altering a user's simulation.
