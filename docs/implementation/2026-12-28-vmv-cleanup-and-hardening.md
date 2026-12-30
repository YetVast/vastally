# VMV cleanup and hardening

**Date:** 2026-12-28
**Branch:** `vmv-hardening`, from `goodmain`
**Status:** done in code, not deployed

## Request

> go through whole code and fix all issues to make the codebase small and safe without disturbing any
> functionality. refactor as much as possible to make the code stronger and robust. no functionality
> should be broken.

"Issues" are the findings of three internal reviews. Those reports are not in this repository.

## Result

| Check | Before | After |
| --- | --- | --- |
| Lines in app, components, lib, services, types and scripts | 85,344 | 47,575 |
| Source files there | 374 | 298 |
| Tests passing | 230 of 232 | 295 of 295 |
| `npm audit` findings | 20 (6 critical) | 3 (0 critical) |
| Type check, lint, production build | pass | pass |

## Changes by commit

| Commit | What changed |
| --- | --- |
| `f4ce4c4` | One storage engine, one API layer and one access decision. The separate routes and pages of the first bureau are gone. |
| `2b0999b` | Members and Contact Requests on the bureau dashboard. The Matches page and profile window are rebuilt from shared parts. |
| `dc1781a` | One biodata parser with limits, and one smaller review editor. |
| `edf6566` | Share links can expire. Share and add-profile screens are split into small parts. |
| `509eb2f` | Next.js 16 and current packages. The page header is split up. |
| `0e1805b` | Security headers, request limits, error pages, and redirects for old addresses. |
| `fe7b1a7` | The unit editor is split. Settings, README and documents describe the app as it is. |
| `d1291f9` | One shared window for all popups. The last unused code is removed. |
| `44badf1` | The "private" choice survives joining a bureau. Visitors' notes show on My Profile. |

## What people will notice

**Members**

- New members wait until the bureau approves them.
- Only a verified email address links a person to an existing record.
- Share links can stop after 7, 30 or 90 days. The default is still "until revoked".
- Visitors' notes on a member's own profile show on My Profile. Visitors are told what is recorded,
  and their internet address is kept without its last part.
- Relatives' phone numbers count as private contact details wherever they are typed. Other members
  do not see full birth dates.
- Link previews show a name only for a valid share link.
- Grooms must be at least 21. The time of birth is optional, and nothing is filled in beforehand.
- Large photos are shrunk before upload. Documents over about 4 MB get a clear message.
- WhatsApp links appear only for numbers whose country is known.

**Bureau admins**

- Contact requests for candidates without a family account arrive under Contact Requests.
- Inviting a member sends no email.
- Deleting a candidate removes the record, its files and what happened with other candidates.
- Two profiles are duplicates when both name and date of birth are the same.
- Hidden Excel sheets are skipped, with a notice.
- "Extracted" and "Modified" badges appear only on the name.

**Everybody**

- Old addresses without a bureau lead to `/vastalliance/...`. Add Profile replaces the old upload form.
- New profile IDs are random and no longer contain a name or a date.
- Very many requests within a few minutes are refused.

## Still open

- Three `npm audit` findings need a new version of `@yetvast/auth` and `@yetvast/auth-ui`.
- A rate-limit rule in the hosting's firewall is advisable beside the limits in the app.
- Automatic checks on GitHub, monitoring and backups are missing.
- The browser checks were run by hand. They are not automatic tests yet.
- Matches reads a bureau's candidates to sort them, which will need work for very large bureaus.

## Before going live

1. Compare `VMV_FIREBASE_PROJECT_ID` with the older `FIREBASE_PROJECT_ID`. If they differ, copy the
   data of the first bureau before deploying.
2. Set `SESSION_SECRET` to at least 32 characters. Changing it signs everybody out.
3. Choose Node 22.15 or newer.
4. Set `VMV_FIREBASE_STORAGE_BUCKET`. Without it, imports work but originals are not kept.
5. Deploy `firestore.rules` and `firestore.indexes.json`.
6. On a preview, try signing in, uploading a photo and importing a file.

Photos in the GitHub repository stay in its history after deletion. Move them to a private bucket
before real families join.

## How it was checked

- Type check, lint, all tests and a production build on the final code.
- By hand in a browser with made-up data: joining, approval, adding and importing profiles, interest,
  contact requests, sharing, visitors' notes and the admin screens.
- Not checked: real sign-in, real photo storage and the live database.

During the work, one test run converted the developer's local practice database to the new format. It
kept 3 profiles, 4 candidates and the settings, and dropped practice records of removed features.
Tests now use temporary files, and the conversion keeps a copy.
