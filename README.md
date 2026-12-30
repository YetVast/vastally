# VMV – Vast Matches Verse (Vivaha Maha Vedika)

A matrimony platform of Yet Vast Solutions. Several bureaus ("units") share one app. Families add
biodata profiles, look for matches, ask for contact details and share profiles through links.
Bureau admins check profiles and members. The live site is https://vmv.yetvast.com.

## Start it on your computer

You need Node.js 22.15 or newer and a GitHub token (classic, with `read:packages`) for the private
`@yetvast/auth` and `@yetvast/auth-ui` packages. Set the token as `NODE_AUTH_TOKEN`.

```bash
npm install
npm run dev
```

Copy [`.env.example`](.env.example) to `.env.local` and fill in what you need. It explains every
setting. Without Firebase settings the app keeps its data in `data/test-db/vastally-test.json`,
which git ignores. A production build never does that: it answers "temporarily unavailable" until
the `VMV_FIREBASE_*` settings are there.

## Check a change

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

The build ends with `scripts/check-server-files.mjs`. It starts every page with only the files that the
host receives, and stops the build when one is missing.

The tests keep their data in memory and in temporary files. They never touch your local data, the
live database or the internet.

## Sample data

```bash
npm run db:test:setup                    # create the local file and add samples
npm run db:test:seed -- --module=seekers # only one kind: profiles, seekers or settings
npm run db:test:cleanup                  # remove the samples and keep everything else
npm run seed:vmv-test-data:dry-run       # show what 100 sample candidates in "vmv1test" would be
```

Admins can do the same at `/unitadmin/test`, which does not exist in production. All of these
refuse to run against anything that looks like the live database.

## Where things are

| Folder | What is in it |
| --- | --- |
| `app/` | Addresses: pages and `app/api` routes. Both stay thin. |
| `components/` | What people see, by area |
| `services/` | What the app does: matches, sharing, imports, members, units |
| `lib/` | Building blocks: access checks, database, reading documents, storage |
| `types/` | Shapes of the stored records and of the answers of the server |
| `scripts/` | Command line tools for sample data and one data migration |
| `tests/` | Automated tests |

Read next: [Architecture](docs/architecture/ARCHITECTURE.md),
[Security](docs/security/AUTHORIZATION_AND_SECURITY.md),
[Data model](docs/data/PROFILE_DATA_MODEL.md) and
[Sign-in](docs/auth/YETVAST_AUTH_INTEGRATION.md). The changes of December 2026 are in
[the cleanup and hardening record](docs/implementation/2026-12-28-vmv-cleanup-and-hardening.md). `docs/implementation` and `docs/decisions`
describe the state of the app on the date they were written.
