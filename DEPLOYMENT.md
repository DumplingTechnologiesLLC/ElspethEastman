# Development and deployment

Develop on a feature branch and open its pull request against `development`. GitHub runs the frontend tests and production build, then checks Django against PostgreSQL, applies migrations twice, and runs backend regression tests. Playwright exercises the compiled application against a separate PostgreSQL test database, including browser workflows and committed visual/API baselines. `Frontend`, `Backend`, and `Playwright` must pass before integration. The checks use test-only credentials and no Heroku secrets. CI tests the merge result once per pull request update. A push to `development` also tests the exact commit used by staging.

Heroku creates a disposable Review App for the pull request after CI succeeds. Its database is provisioned separately, the existing data migrations provide sample content, and email goes to the console backend. Review Apps expire after one day of inactivity. Treat the URL as temporary and use example data when testing.

After integration, staging tracks `development` and waits for CI. Its persistent URL is [elspetheastman-staging](https://elspetheastman-staging-88aaa77aa136.herokuapp.com/), also available from the `elspetheastman-cicd` pipeline. Check the build and release logs when a deployment fails; a successful build can still have a failed migration release.

## Iterate on a change

1. Branch from the current `development` revision and open a pull request with `development` as its base. Direct pushes, force pushes, and deletion are blocked, including for administrators.
2. Wait for all three required GitHub Actions checks and the Heroku Review App deployment. Open the preview, exercise the changed behavior, and run the revision smoke check below with the PR's full head SHA.
3. Push any follow-up changes to the same feature branch. Each update reruns CI and rebuilds the preview. Confirm both the required checks and the preview's new SHA before integrating.
4. Merge the passing PR, then wait for the `development` push checks and staging deployment. Validate staging against the merge commit SHA before starting dependent work.

A failed check blocks integration. Heroku's initial Review App creation waits for CI, but [updates to existing previews can deploy even when CI fails](https://devcenter.heroku.com/articles/github-integration-review-apps#review-apps-and-ci). Required branch checks enforce integration into `development`, and staging separately waits for CI before deployment.

A failed Heroku build or migration release needs investigation even when GitHub CI is green. Use a corrective PR or, if staging is unusable, roll back a known staging release with `heroku rollback vNN --app elspetheastman-staging`. An application rollback does not reverse database migrations.

## Build and migration behavior

The Node buildpack runs before Python. The Node buildpack installs the root pnpm lockfile and runs `heroku-postbuild`. Vite compiles React and writes the full Git commit, entry script and SHA-256 checksums of the compiled scripts and stylesheets to `/static/revision.json`. It also produces a Django-compatible asset manifest. The Python buildpack installs `poetry.lock` with Poetry and collects the generated static files. Build output is ignored by Git; frontend edits need no manual bundle commit.

The `release` process runs `python manage.py migrate --noinput` on each release, including subsequent Review App updates. Keep migrations compatible with the previous application version. Data initialization must preserve content already edited through the CMS.

Staging and Review Apps set `DEPLOYMENT_ENV` and `EMAIL_BACKEND`. Configuration rejects a live email backend in those environments, including when `DEBUG=False`. Staging has its own database and no Mailgun key. Future uploaded media must also use separate non-production storage.

The public contact form uses shared database quotas. `CONTACT_SUBMISSIONS_PER_CLIENT_HOUR` defaults to 3, `CONTACT_SUBMISSIONS_PER_DAY` to 20 sitewide per 24 hours, and `CONTACT_SUBMISSIONS_PER_30_DAYS` to 100 sitewide per 30 days. These positive integer settings use rolling windows and count each admitted submission, including delivery failures. The per-client quota uses the Heroku router's observed peer in Heroku deployments and the socket peer elsewhere. Each IPv6 `/64` shares a quota. Expired quota records are pruned on the next submission.

The contact endpoint accepts request bodies up to 64 KiB and messages up to 4,000 characters. When a quota fills, the endpoint returns `429` with a `Retry-After` header in seconds.

The inline form sends a UUIDv4 `Idempotency-Key` per message. Both contact routes share the receipt for 30 days. A retry with the same validated fields checks the original delivery without spending another quota slot or sending again. A sent message returns `200`, an unconfirmed delivery returns `202`, and changed content under the same key returns `409`. Older clients may omit the header. Check the contact and provider records before manually resending an unconfirmed message.

## Validate a deployed revision

The legacy and v2 token login endpoints share a rolling 15-minute login limit. `LOGIN_ATTEMPTS_PER_CLIENT` defaults to 30 and `LOGIN_ATTEMPTS_PER_ACCOUNT` defaults to 10. These positive integer limits count failed and in-progress password checks. A successful sign-in releases its reservation. The per-client limit uses the Heroku router's observed peer on Heroku and the socket peer elsewhere. Each IPv6 `/64` shares a client budget. A limited sign-in returns `429` and `Retry-After` in seconds.

Run the [Playwright regression suite](e2e/README.md) before submitting a behavior change. Review intentional screenshot and API snapshot updates in the same PR. CI publishes its HTML report, failure screenshots, videos, and traces as artifacts for 14 days.

Run `python scripts/smoke-deployment.py <preview-or-staging-url> <full-git-sha>` with the HTTPS origin shown in the Heroku pipeline. The default check uses only GET requests. It verifies the deployed commit, all six unique page identities and current slugs, the renderer inputs for each page, public and CMS routes, login, and historical API reads. Redirects fail the check. Each shell must include the build entry script and a stylesheet. The checker downloads each referenced bundle once, verifies its MIME type and compares its bytes with the build checksum.

Add `--contact` to exercise the real contact form after those checks pass. The command asks `OPTIONS /api/v2/contact/` to confirm that the app is a Review App or staging with console email. The server checks the same condition when it receives the marked submission. Production, live email backends and deployments without this confirmation cannot opt in. The first successful submission consumes one normal quota slot. Retries for the same origin and commit reuse the contact receipt during its 30-day retention window. A replay confirms the earlier delivery. Use a new deployment commit to test a new delivery.

The deployment tests use Django and the compiled build locally. When changing `PageContentDTO`, update the required renderer fields in `scripts/smoke-deployment.py` and test the affected page.

For local checks, use Node 22.22.3, pnpm 12.18.0, Python 3.11, and Poetry 2.5.1:

```sh
pnpm install --frozen-lockfile
poetry sync
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:coverage
pnpm build
pnpm storybook:build
poetry run python manage.py collectstatic --noinput
poetry run python manage.py makemigrations --check --dry-run
poetry run coverage run manage.py test --noinput
poetry run coverage report
pnpm test:e2e:docker
```

Supply `SECRET_KEY`, `CONTACT_EMAIL`, `DEFAULT_FROM_EMAIL`, and `DEFAULT_TO_EMAIL` in the environment. Use `DEBUG=False`, `HEROKU=False`, `DEPLOYMENT_ENV=ci`, and `EMAIL_BACKEND=django.core.mail.backends.locmem.EmailBackend` for deployment-equivalent tests. `DATABASE_URL` selects PostgreSQL; without it, local development uses SQLite. `pyproject.toml` declares runtime and development dependencies, and `poetry.lock` freezes their resolved versions. Keep lockfile updates in the same PR as dependency changes.

The `Frontend` check enforces strict TypeScript, Oxlint, the architecture checker, Prettier, and 100% unit coverage, then builds the client and Storybook. `Backend` enforces 100% Django statement and branch coverage against PostgreSQL. `Playwright` checks the compiled application and every isolated Storybook story using the pinned Linux browser image. The existing required job names remain stable.

## Production release boundary

`master` remains at its existing revision and is locked against updates, including administrator pushes. This development setup makes no production deployment or configuration changes. The existing production GitHub auto-deploy binding remains configured for `master`.

A production release requires a separate, explicit operation: review the staging-tested commit, prepare a database backup and application rollback target, arrange the manual production deployment/promotion policy, and deliberately unlock the release branch. Never merge into `master` or push to the `heroku` Git remote as part of ordinary development. Application rollback does not restore database or uploaded-media state.
