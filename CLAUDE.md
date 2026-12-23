# survey-sentry-pro

The owner works on this project in two places: Claude Code in the cloud, and Claude Code on their Windows PC.
GitHub is the only thing the two share, so keeping GitHub up to date is part of every task. Talk to the owner in Hebrew.

## Which environment am I in

- `CLAUDE_CODE_REMOTE` is set: **cloud**. The checkout is fresh, and pushing is already part of every cloud session.
- Otherwise: **local PC**. The folder may be days behind GitHub and may hold uncommitted work from an earlier session.

## Local PC: start and end of work

At the start of a session, before changing anything:
1. Run `git status`. If there are uncommitted changes, tell the owner what they are before going on. Never discard them.
2. Run `git fetch origin` and bring the current branch up to date (`git pull`). If `package-lock.json` changed, run `npm install`.
3. If you are on `main`, branch first for new work (`claude/<topic>`), as in the cloud.

When a piece of work is done, or the owner says they are stopping: commit and push it, so the cloud sees it.
A fix that stays only on the PC does not exist for the cloud.

## Both environments

- Never commit `.env.development.local` or any other `*.local` file, and never write real keys into the repository.
- Development and tests use only the TEST Supabase project (`lbyunqijwtwviothfwnh`). The live project (`dkbujtvotivpqyomyhnf`) is for the deployed site. Its keys live only in GitHub Secrets.
- If a push is rejected because the other environment pushed first, merge (`git pull`) and push again. Never force-push `main`.
- Deploys happen only from `main`, through `.github/workflows/deploy.yml`.

## Commits

- When a request includes several kinds of changes, make a separate commit for each kind: bug fix; new
  feature or behaviour change; design or wording only; security and permissions; cleanup with no
  behaviour change; docs and knowledge.
- Unrelated changes of the same kind also get separate commits: two unrelated bugs are two commits.
- Keep together what only works together: a change with its tests, the database migration it needs, its
  changelog line and any synced copies. Every commit must leave the project working.
- If changes are too entangled in the same lines to separate safely, make one commit and list each
  change in its message.
- Subject line: "Area: what changed", following the project's existing style.
- This rule only says how to split commits. When to commit, push or merge follows the rest of
  this file and the owner's request.

## Commands

- `npm run dev`: dev server at http://localhost:8080. Needs `.env.development.local`. Create it with `node scripts/setup-local.mjs`.
- `npm test`: vitest. Uses `.env.test` and needs no real keys.
- `npm run build`: production build check.

Owner's setup guide in Hebrew: `docs/local-setup.md`.
