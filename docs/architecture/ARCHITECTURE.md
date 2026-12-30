# VMV architecture

## Overview

```mermaid
flowchart TD
    Browser -->|pages and /api, same address only| App["VMV (Next.js on Vercel)"]
    App -->|sign-in, GitHub access| Auth["Yet Vast Auth"]
    App -->|all records| Firestore[("Firestore: VMV_FIREBASE_*")]
    App -->|original biodata documents| Bucket[("Private Firebase bucket")]
    App -->|profile photos| GitHub[("Private GitHub repository")]
```

The browser never talks to the database, the bucket or GitHub. Everything goes through the server,
which checks who is asking.

- **Framework:** Next.js 16 (App Router), React 19, TypeScript, CSS Modules with the design tokens
  in `lib/tokens`, Lucide icons.
- **Sign-in:** `@yetvast/auth`. See [the sign-in document](../auth/YETVAST_AUTH_INTEGRATION.md).
- **Quality checks:** `npm run typecheck`, `lint`, `test`, `build`.

## How a request is answered

1. `proxy.ts` gives each page its content security policy. `next.config.js` adds the other security
   headers and sends old addresses to the first bureau, `vastalliance`.
2. A route in `app/api` is built with one of the functions in `lib/api/route.ts`: `publicRoute`,
   `signedInRoute`, `vmvAdminRoute`, `unitAdminRoute`, `unitMemberRoute` or `unitFileRoute`. They
   check access and, for changes, the CSRF token, and turn errors into safe answers.
3. The route reads the input and calls a service. Services hold the rules, throw `HttpError` for
   things the person should know, and use the stores in `lib/db`.
4. In the browser, `lib/client/api.ts` sends all requests and `useApiData` loads lists.

Pages of a bureau go through `lib/vmv/unit-pages/` and `unit-page-shell.tsx`, which make the same
access decision as the routes (`lib/api/access.ts`). There is one file per page, so that a page only
loads its own code.

## Roles

- **VMV_ADMIN:** the one account in `YETVAST_VMV_ADMIN_USER_ID`. Manages all bureaus.
- **UNIT_ADMIN:** listed inside the bureau's record. Manages that bureau's profiles, members and
  contact requests.
- **SEEKER:** a member of one bureau at a time. New members wait until the bureau approves them.

## Data

`lib/db/document-db.ts` defines a small document database with three engines: Firestore, a local
JSON file for development, and memory for tests. The stores (`seeker-store`, `alliance-store`,
`registration-store` and so on) are written once against it. Production works with Firestore only.

| Collection | Content |
| --- | --- |
| `vmv_units` | Bureaus, with their admins |
| `vmv_seekers` | Members: one record for each person and bureau |
| `units/{unitId}/seekers` | Candidates (biodata profiles) |
| `units/{unitId}/alliances` | What happens between two candidates, or between a member and one candidate |
| `units/{unitId}/profileShareTokens` | Share links, stored as hashes |
| `profiles` | Profiles of the first version, still listed on the unit dashboard |

The first bureau, `vastalliance`, keeps its records in collections of the same names at the top
level. Fields are described in [the data model](../data/PROFILE_DATA_MODEL.md).

## Reading biodata documents

`lib/document-processing` turns a file into a biodata record in steps: `extraction` (PDF, Word,
Excel, CSV, text, photo), `parsing` into sections and label/value rows, `normalization` and
`validation` of dates, gender and phone numbers, and `mapping` to the record. Text in photos is
recognised on the server and scanned PDFs in the browser, both with files from `public/ocr` and the
installed packages. Nothing is sent to other services. `services/profile-ingestion.service.ts` uses
this for pasted text, single files and bulk imports. Imported profiles start as drafts that a person
reviews.

## Files

- **Photos** go to the private GitHub repository through `lib/github`, with short-lived access from
  Yet Vast Auth. `services/seeker-file.service.ts` checks who may see each one.
- **Original documents** go to the private bucket (`lib/storage`). When that is not set up, the
  import works and says that the original was not kept.
