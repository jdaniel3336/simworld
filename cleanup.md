# Cleanup Routine

This routine keeps GitHub in step with the work. It does two things:

1. Keeps each open pull request current with `main`.
2. Keeps each open issue's comments current with the pull requests that deliver it.

`CLAUDE.md` says when to run it. It is also safe to run by hand at any time.

## When to run

- At the start of every session, before other work.
- Before reporting completion of any task that opened or updated a pull request.
- When the user asks for a cleanup.

## Hard limits

- Never merge a pull request.
- Never close an issue or a pull request, even when every linked pull request is merged. Report it as ready to close instead.
- Never delete `main`, local or remote. Never delete the branch that is checked out.
- Delete a branch only under step 4, and only when it is stale. Never delete a branch that an open pull request uses as its head or its base.
- Never push to `main`. Never open a pull request from `main` into itself.
- Never force-push or rewrite history.
- Never resolve a merge conflict automatically. Abort it and report it.
- Never edit issue titles, issue bodies, or pull request titles. Comments only.
- Never post secrets, personal details, or private content. Use only pull request numbers, branch names, states, test results, and the limitations already written in each pull request.
- Never touch unrelated uncommitted changes. If the working tree is dirty, skip the steps that switch branches and report it.

## Steps

### 1. Sync

- Run `git status`. If the working tree has uncommitted changes, skip step 2 and report it. Step 3 still runs.
- Run `git fetch origin --prune`.

### 2. Keep open pull requests current

For each open pull request:

1. Skip it if `origin/main` has nothing the head branch lacks: `git rev-list --count origin/<head>..origin/main` is `0`.
2. Otherwise, check out the head branch, tracking `origin/<head>` if needed, then run `git merge --no-commit --no-ff origin/main`.
   - If the merge conflicts, run `git merge --abort`, record the conflict, and move on.
3. Run `npm test`. If it fails, run `git merge --abort`, record the failure, and move on.
4. Otherwise, run `git commit --no-edit` and then `git push origin <head>`. Never use `--force`. If the push is rejected, record it and move on.
5. Return to the branch you started on.

Use `--no-commit` so that a failed check can be aborted before anything is committed.

### 3. Link open issues to their pull requests

1. List open issues with `gh issue list --state open --json number,title`.
2. List pull requests with `gh pr list --state all --limit 100 --json number,title,state,headRefName,baseRefName,body,mergedAt`.
3. For each open issue `N`, collect the pull requests that link to it. A pull request links to `N` when its body or title contains `Refs #N`, `Closes #N`, or `#N`, or when its head branch starts with `<type>/N-`.
4. If no pull request links to `N`, do nothing for that issue.
5. Build the status line from the linked pull requests and their states, for example `#13=merged #19=merged`. Sort the numbers.
6. Read the issue's existing comments with `gh issue view N --json comments`. Skip the issue if a comment already contains the same status line, or already names every linked pull request with its current state.
7. Otherwise, post a comment with `gh issue comment N --body-file <file>`, using this shape:

   ```
   <!-- cleanup-status: #13=merged #19=merged -->
   **Status update**, <date of this run>

   Delivered by:
   - #19 (merged into `main`)
   - #13 (merged into `main`)

   Checks: <results from the linked pull request's Validation section>
   Not yet checked: <from the linked pull request's Known limitations>
   ```

   Keep it short. Copy results and limitations from the pull request. Do not invent them.

8. Do not close the issue. If every linked pull request is merged, list the issue under "ready to close" in the report.

Comments are posted from the account the `gh` CLI is logged into.

### 4. Delete stale branches

A branch is stale when its work has been merged and nothing open still depends on it. `main` is never deleted.

**Remote branches.** Delete `origin/<branch>` only when all of these hold:

1. Its pull request is merged. A closed pull request that was not merged is not stale. Report it and keep the branch.
2. The branch is not `main`.
3. No open pull request has it as its head or its base.

Delete with `git push origin --delete <branch>`. Never use `--force`.

**Local branches.** Delete a local branch only when all of these hold:

1. It is not `main`, and it is not the checked-out branch.
2. Either its upstream is gone (`git branch -vv` shows `: gone]`), or it is fully merged into `origin/main` (`git branch --merged origin/main` lists it).
3. Delete with `git branch -d`. This is the safe form and refuses unmerged work. Never use `-D`. If git refuses, keep the branch and report it.

**Recording deletions.** Before deleting any branch, record its commit with `git rev-parse <branch>`. Put each deletion in the report with that commit, so the branch can be restored with `git branch <name> <commit>`. A remote branch can be restored with `git push origin <commit>:refs/heads/<name>`.

### 5. Report

Finish with a short report under these headings:

- **Pull requests synced:** each one that was merged forward, with its result.
- **Skipped or failed:** each conflict, failed check, rejected push, or uncommitted change.
- **Issues commented:** each issue, with the status line it now shows.
- **Issues unchanged:** issues with nothing new to say.
- **Ready to close:** issues whose linked pull requests are all merged.
- **Branches deleted:** each remote and local branch removed, with its commit.
- **Branches kept:** each stale-looking branch that was kept, and why.

## Scheduling

- The session-start and pre-completion runs happen because `CLAUDE.md` asks for them. They are not enforced by a hook.
- A timed run needs a scheduled task set up outside this file. This file does not set one up.
