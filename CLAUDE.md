# simworld — CLAUDE.md

## Project Overview

simworld (`existence-sim` in `package.json`) is a private Node ES-module project.

| Path | Purpose |
|---|---|
| `server.js` | Node server (`npm start`) |
| `index.html` | Browser page |
| `src/` | Simulation code: `sim.js`, `agent.js`, `render.js` |
| `test/` | Node test runner tests (`sim.test.js`) |

The whole project is one Git repository at the root, with `origin` at `https://github.com/jdaniel3336/simworld.git`.

## Development Scope

- Prefer existing architecture, conventions, and dependencies.
- Avoid unrelated changes, unnecessary abstractions, and premature optimization.
- Keep business logic (`src/sim.js`, `src/agent.js`) independent of rendering (`src/render.js`).

## Git Workflow

### Branch Model

- `main` is the release branch. Feature, fix, and docs work reaches `main` only through a pull request.
- Feature, fix, and docs branches are cut from `main` and merged back into `main` through a PR.
- The GitHub remote is `origin` (`https://github.com/jdaniel3336/simworld.git`). Branch protection is not assumed, so these rules are enforced by this file only.
- Never push directly to `main`.

### Starting a Task

- Inspect the working tree with `git status`.
- Fetch the latest remote changes (`git fetch origin --prune`).
- Create a dedicated task branch from `main`, or resume the existing branch for that task.
- Never develop directly on `main`.
- Never discard, stash, overwrite, or commit unrelated user changes without permission. If the working tree has changes that belong to someone else's work, leave them unstaged and out of commits.

### New Features and Issues

- Whenever the user asks for a new feature, first check whether a GitHub issue already covers it (`gh issue list --state open`, searching titles and bodies).
- If no issue covers it, create one before starting the work, with a clear title and the acceptance criteria as the body.
- Put the issue number in the task's branch name, in every commit message as `Refs #N`, and in the PR's Issue section.
- Do not start feature work until an issue exists for it.

### Branch Naming

Format: `<type>/<issue-number>-<short-description>`

Omit the issue number when none exists. Use lowercase, hyphen-separated descriptions.

Types: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `ci`.

Examples:
- `feat/1-add-agent-needs`
- `fix/12-incorrect-tick-order`
- `docs/claude-workflow`

### Commits and Pushes

Use Conventional Commits: `<type>(<scope>): <description>`

Examples:
- `feat(sim): add hunger decay to agents`
- `fix(render): handle empty world`
- `test(sim): verify tick ordering`

- Make atomic, focused commits at meaningful development milestones.
- Review staged changes and include only task-related files.
- Reference the issue in the commit body using `Refs #<issue-number>` when available.
- Commit and push once the task's validated work is complete.
- Configure upstream tracking on the first push using `git push -u origin <branch-name>`.
- Never commit secrets, machine-specific configuration, or generated files.
- Never force-push, rewrite published history, delete branches, bypass protections, or execute destructive Git commands without permission.
- Never push or merge directly into `main`.

### Pull Requests

Open a PR once a task's work is complete and pushed (see Definition of Done). Every PR targets `main`.

- Use the GitHub CLI (`gh pr create --base main`).
- First check for an existing PR on the branch (`gh pr list --head <branch>`). If one exists, push to it and update its description with `gh pr edit`. Do not open a duplicate.
- Title: the Conventional Commit subject of the branch's main commit.
- Body, in this order:
  - **Summary:** what changed and why, in a few sentences.
  - **Changes:** the files or areas touched.
  - **Validation:** each command run (`npm test`, and any others) with its result. Include failures verbatim.
  - **Known limitations:** anything not tested here, outstanding issues, and blockers.
  - **Issue:** `Closes #<issue-number>` when the issue is fully resolved, otherwise `Refs #<issue-number>`. Omit when there is no issue.
  - End with the line: `🤖 Generated with [Claude Code](https://claude.com/claude-code)`
- If any required validation failed, open the PR as a draft and state the failures in the Validation section.
- Never merge a PR without the user's permission.
- Never mark a draft ready or change a PR's base branch without permission.
- Report the PR URL in the final message.

## Validation

Run from the repository root:

- `npm test` — Node test runner (`test/sim.test.js`).
- `npm start` — Starts the server, for manual checks in the browser when the change affects the page.

## Cleanup Routine

Follow [`cleanup.md`](cleanup.md) at the repository root:

- At the start of every session, before other work.
- Before reporting completion of any task that opened or updated a pull request.
- Whenever the user asks for a cleanup.

It keeps open pull requests current with `main` and keeps each open issue's comments in step with the pull requests that deliver it. It never merges, closes, deletes, or force-pushes.

## Definition of Done

Before completing any task:

1. Confirm all assigned requirements are satisfied.
2. Review changes for unintended modifications.
3. Run `npm test`. Fix introduced regressions.
4. Commit and push all task-related changes. Leave unrelated working-tree changes alone.
5. Confirm the remote branch is current and no uncommitted task-related changes remain.
6. Open the pull request as described under "Pull Requests", or update the existing one.
7. If the task opened or updated a pull request, run the cleanup routine in `cleanup.md` before reporting completion.

Report:

- Implementation summary.
- Branch name.
- Commit hashes.
- Validation results.
- Push status.
- Pull request URL and whether it is a draft.
- Outstanding issues or blockers.

Never claim successful completion when required validation, commits, or pushes have failed. Report failures explicitly.
