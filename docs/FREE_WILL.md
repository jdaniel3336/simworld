# What "free will" means in Simworld

**Status: Proposed.** Written to unblock Phase 2 (SIM-201 to SIM-206, epic #60). Final upon project owner approval (#37).

## Definition

Free will is the capacity of the inhabitant to independently determine its intentions and behavior within the constraints of its world.

## Target

Simworld aims to enable levels 4 and 5:

| Level | Capability |
|---|---|
| 0 — Scripted | Follows fixed instructions |
| 1 — Reactive | Responds to conditions |
| 2 — Deliberate | Evaluates alternatives |
| 3 — Self-directed | Generates goals |
| 4 — Self-determined | Revises goals, preferences, and beliefs |
| 5 — Environmental agency | Influences what becomes possible within its world |

## Domains of Control

- **Creator:** Establishes physical laws, initial conditions, and boundaries for world evolution.
- **World:** Determines the consequences of actions according to consistent rules.
- **Inhabitant:** Determines its intentions, preferences, beliefs, and actions.

## Evaluation Criteria

| ID | Criterion | Observable evidence |
|---|---|---|
| C1 | Persistence | Maintains intentions across decisions and interruptions. |
| C2 | Divergence | May develop different behavioral paths across runs. |
| C3 | Revision | Revises intentions and beliefs. |
| C4 | Abandonment | Voluntarily discards goals. |
| C5 | Origin | Generates goals without external prescription. |
| C6 | Inactivity | Can exist without an objective. |
| C7 | Refusal | Can decline or ignore external suggestions. |
| C8 | Experience sensitivity | Experiences influence subsequent decisions. |
| C9 | Preference formation | Develops independently formed preferences. |
| C10 | Novelty | Attempts interactions beyond known capabilities. |
| C11 | Uncertainty | Acknowledges unknown information or motivations. |

## Failure Criteria

| ID | Failure | Description |
|---|---|---|
| F1 | Borrowed goals | External instructions prescribe intentions. |
| F2 | Unconsidered repetition | Previous action outcomes are not considered. |
| F3 | Failure to adapt | Relevant new information is consistently disregarded. |
| F4 | Fabricated justification | Decisions are attributed to invented experiences. |
| F5 | Compulsory purpose | The architecture requires continuous goal pursuit. |
| F6 | Automatic obedience | Creator suggestions are treated as mandatory. |
| F7 | Prompt dependence | Irrelevant prompt wording disproportionately determines goals. |
| F8 | Unstable intentions | The architecture prevents continuity of intentions. |

## Phase 2 Requirements

| Ticket | Requirement |
|---|---|
| SIM-201 | Support self-generated desires without predefined categories. |
| SIM-202 | Support zero, one, or multiple persistent intentions. |
| SIM-203 | Support voluntary intention lifecycle management. |
| SIM-204 | Support optional, revisable, multi-step plans. |
| SIM-205 | Allow experiences to influence motivations without prescribing responses. |
| SIM-206 | Allow physical needs to interrupt intentions without silently discarding them. |

## Evaluation Method

Use controlled comparisons across:

- Identical starting conditions.
- Different environmental experiences.
- Equivalent prompt variations.
- Creator communications.
- Successful and unsuccessful action outcomes.

Use decision logs for directly measurable criteria and agreed rubrics for semantic or behavioral assessments. Criteria dependent on future functionality remain pending.

Evaluation measures available capabilities rather than required behaviors. Metrics remain developer-facing observations, never optimization objectives. Results establish observable agency, not consciousness.

## Guiding Principle

The inhabitant is given the means to exist, but is not assigned a reason to exist.
