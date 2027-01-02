# TokoBoss

TokoBoss is a sophisticated e-commerce platform built with Next.js 15, Expo, Drizzle ORM + Neon Postgres.

## Stack

- **Frontend**: Next.js 15 App Router (TypeScript)
- **Mobile**: Expo
- **Database**: Drizzle ORM + Neon Postgres (planned)

## Workspace Structure

```
web/          # Next.js web application
mobile/       # React Native mobile application
infra/        # Infrastructure and database migrations
packages/     # Shared libraries and packages
```

## Commands

```bash
pnpm install               # Install all workspaces
pnpm typecheck             # Run TypeScript checks
pnpm lint                  # Run linters
pnpm --filter <pkg> typecheck  # Run scoped typecheck (e.g. @tokoboss/config)
```

## Rebase Policy

Feature branches must rebase onto `origin/main`, never merge `main` into the branch.

1. `git fetch origin main`
2. `git rebase origin/main`
3. Resolve conflicts
4. `pnpm install` (fix lockfile)
5. `pnpm typecheck`
6. `git push --force-with-lease`

For package.json or pnpm-lock.yaml conflicts, keep union of dependencies and re-run `pnpm install`.

## Migration Rebase Rule (Drizzle / Neon)

Migrations in `infra/drizzle/` are strictly ordered.

When a rebase onto `main` produces migration conflicts:

1. **Never renumber `main`.** Already-merged migrations on `main` are immutable.
2. **Branch migrations always move after `main`.** Find max sequence on `main`, then renumber every branch-only migration to `max+1, max+2, ...` in original creation order.
3. **Rename files + fix metadata:** rename the `NNNN_*.sql` files, update `meta/_journal.json` entries (filename + idx), and fix any references in code/docs/down-migrations.
4. **Resolve the rebase:** `git add` the renamed files, `git rm` the old conflicting paths if still staged, then `git rebase --continue`.
5. **Verify:** `pnpm --filter @tokoboss/database typecheck` and confirm `ls infra/drizzle/*.sql` is gap-free with no duplicates vs `origin/main`.

Example: `main` ends at `0003_...`, branch adds `0003_...` + `0004_...` → renumber branch files to `0004_...` + `0005_...`.
