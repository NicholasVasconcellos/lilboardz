# Contributing

Issues and pull requests are welcome. Start with issues labeled "good first issue".

## Before you open a PR
Run `npm run typecheck && npm test && npm run build`.

## Tutorial lessons

A new main control or shortcut needs a new or updated tutorial lesson: text in `packages/schema/src/tutorial.ts`, behaviour in `apps/web/src/app/tutorial/lessons/`. `apps/web/src/app/tutorial/lessons.test.ts` finishes every lesson headlessly, so a UI or engine change that breaks one fails CI.

## Merge gates
`main` is protected. A PR merges only when all of these pass:
- `test`: audit, typecheck, tests, build (`ci.yml`)
- `licenses`: dependency license allow-list (`license-check.yml`)
- `codeql`, `dependency-review`: security scans (`security.yml`)
- `claude-review`: AI code review (`claude-review.yml`). Its findings are inline comments; resolve every conversation before merge.

Merging to `main` deploys the site (`pages.yml`).

## Licensing
By contributing, you agree your work is licensed under the [MIT license](LICENSE).

Sign off each commit to confirm you wrote it or have the right to submit it, per the [Developer Certificate of Origin](https://developercertificate.org/):

    git commit -s -m "Your message"

- Don't submit code, assets or templates copied from other products (including Miro).
- New dependencies must pass `node scripts/check-licenses.mjs` (no GPL, AGPL, BUSL or other copyleft or source-available licenses).
- See [docs/legal/TRADEMARKS.md](docs/legal/TRADEMARKS.md) before naming other products in UI or docs.
