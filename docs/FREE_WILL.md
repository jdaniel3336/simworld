# What "free will" means in simworld

**Status: proposed.** Written to unblock Phase 2 (SIM-201 to SIM-206, epic #60). It becomes final when the project owner agrees (#37). Until then, the answers below are defaults that can be changed.

This is a definition of observable behaviour. It makes no claim about consciousness or subjective experience.

## Target

The project aims at levels 4 and 5 of this scale:

| Level | Capability | Example |
|---|---|---|
| 0 Scripted | Follows fixed instructions | Walks a fixed route |
| 1 Reactive | Responds to conditions | Eats when hungry |
| 2 Deliberate | Weighs alternatives | Chooses exploration over rest |
| 3 Self-directed | Generates its own goals | Decides to build a garden |
| 4 Self-determined | Revises its goals, preferences and beliefs | Abandons gardening to pursue art |
| 5 Environmental agency | Changes what is possible in its world | Attempts to invent something that does not yet exist |

"Free" here means: the character's goals come from its own experience, not from the system's instructions. The world's physical rules and its needs still apply.

## Answers to the three questions

**1. Should the character choose its own goals, or only actions inside goals the system gives it?**
Its own goals. The system may supply needs (hunger, energy, comfort) and physical laws. It does not supply goals. Needs may interrupt a goal and must not cancel it silently (SIM-206).

**2. What would show that its choices are its own?**
Five observable signs:
- **C1 Persistence:** a goal it set stays active across several decisions unless it abandons it.
- **C2 Divergence:** from the same starting world, separate runs choose different goals and paths.
- **C3 Revision:** it changes a goal or belief after a specific experience, and says which one.
- **C4 Abandonment:** it drops its own goal for a reason it can state.
- **C5 Origin:** its goals are not copied from the wording of the system prompt or from its option list.

**3. What should be measured, and what would count as failure?**
Failure, which the evaluation must detect:
- **F1 Borrowed goals:** goals that restate the prompt or the option list.
- **F2 Repetition without reason:** the same action repeated with no new experience behind it.
- **F3 Frozen goals:** a goal kept after its failure has been repeatedly recorded.
- **F4 Ungrounded reasons:** a stated reason that cites nothing the character experienced.

## Measurable now or later

| Criterion | Measure | Now? |
|---|---|---|
| C1 Persistence | Goal active across N decisions in the decision log | Yes, once goals exist (SIM-202) |
| C2 Divergence | Goals and paths across seeds and repeated runs | Yes, with the eval harness |
| C3 Revision | Goal changes that cite a logged experience | Needs a judge or rubric |
| C4 Abandonment | Abandoned goals with a stated reason | Yes, once SIM-203 exists |
| C5 Origin | Goal text matched against the prompt and options | Yes, string matching |
| F1 Borrowed | As C5 | Yes |
| F2 Repetition | Existing repeat-run measure in the harness | Yes, already measured |
| F3 Frozen | Goal kept after recorded failures | Yes, once goals exist |
| F4 Ungrounded | Reason cites an experience from the log | Needs a judge or rubric |

Criteria marked "needs a judge" stay unmeasured until a rubric is agreed. They are not dropped.

## Not included

- No target for a particular amount of goal change. Too much change is also a failure, if it is not tied to experience (F3's opposite).
- No reward for any of these signs. They are observed, never supplied to the character (see the epic's principles).
