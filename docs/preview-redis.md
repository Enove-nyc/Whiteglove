# Preview Redis reset

`scripts/preview-redis-reset.mjs` is run by hand. It creates a new free temporary Upstash database, writes the credentials only into a secrets directory, seeds the QA accounts and the Lake Como QA trip, and sets the preview Redis secrets.

```
node scripts/preview-redis-reset.mjs --preview web-cpu-1 --preview web-cold-start --secrets-dir /path/to/secrets
```

Optional flags:

- `--dry-run` does the checks and prints what it would do, without creating a database, writing Redis, or setting preview secrets.
- `--identity-env <file>` reads `WGI_IDENTITY_SECRET` and `WHITE_GLOVE_SESSION_SECRET` when the seed needs them.
- `--accounts <file>` reads `WGI_QA_TEST_ACCOUNTS` when that list is not already in the environment.

The QA list must include `enove@mail.grokbot.com`. The Lake Como trip comes from `data/qa-lake-como-trip.ts`.

The script prints the new trip id, share codes and account emails. It never prints the Redis token, and it never writes secrets into the repository.

Safety:

- It refuses to run if the target URL matches the production Redis host (`WGI_PRODUCTION_REDIS_HOST` or `--deny-host`), or if any environment name or value names production.
- Every Redis write goes only to the database this run just created.
- It never touches production Redis or a protected trip.
- Credential files in `--secrets-dir` are `preview-upstash-<date>.env` and `preview-upstash-<date>.md`, mode 600.

Preview secrets are set with `wrangler preview secret put`, the same command the preview deploy notes use, with the value passed on stdin.
