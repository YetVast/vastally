# Implementation Record: Firestore Composite Indexes for VMV UnitAdmin Dashboard

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Branch:** `goodmain`  
**Status:** Index definitions updated and validated locally; production deployment and Firebase Console `Enabled` state verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
Fix the Firestore composite index error in the VMV UnitAdmin Dashboard.

**Observed error:**

`9 FAILED_PRECONDITION: The query requires an index.`

The error appears when loading the Candidate Profiles tab for unit `vmv1test` in production Firestore project `vmverse-prod`.

### Requirements

1. Inspect the exact Firestore query used by the Candidate Profiles tab and identify all required composite indexes.
2. Inspect all other UnitAdmin dashboard queries for missing indexes.
3. Update the repository's `firestore.indexes.json` with the exact required index definitions, including collection name, collection scope and field ordering/directions.
4. Preserve all existing indexes, especially those for `vmv_seekers` and `vmv_units`.
5. Do not modify Firestore queries or application functionality merely to bypass the error.
6. Do not create unnecessary duplicate indexes.
7. Provide the exact Firebase deployment command:

   `firebase deploy --only firestore:indexes --project vmverse-prod`

8. Verify that the index definitions are valid and document which indexes must finish building before retesting.

**Important:** Do not claim the production error is fixed until the indexes have been deployed and reached the Enabled state in Firebase Console.

Do not modify Yet Vast Auth, `vmv_units` schema, Seeker registration logic or unrelated application functionality.
````

---

## Part B — Initial Repository Findings

- **OBSERVED:** `firestore.indexes.json` previously contained only the two `vmv_seekers` composite indexes (`unitId ASC, yvUserIdNormalized ASC` and `unitId ASC, emailNormalized ASC`).
- **OBSERVED:** `vmv_units` (`lib/db/firestore-vmv-store.ts`) uses only single-field queries (`slug ==`, `idempotencyKey ==`, `activeUnitAdminUserIds array-contains`, `pendingUnitAdminEmails array-contains`), requiring zero composite indexes.
- **OBSERVED:** UnitAdmin dashboard Candidate Profiles tab (`FirestoreProfileStore.listProfiles` in `lib/db/firestore-store.ts`) executes:
  - `.where("isDeleted", "==", false).orderBy("createdAt", "desc")` (default unfiltered load — triggers `9 FAILED_PRECONDITION`).
  - `.where("isDeleted", "==", false).where("status", "==", query.status).orderBy("createdAt", "desc")` (status filter & `listPublicProfiles` with `status == "VERIFIED"`).
- **OBSERVED:** Other stores audited:
  - `FirestoreSubmissionStore` (`document_submissions`): `.where("status", "==", status).orderBy("createdAt", "desc")` and `.where("userId", "==", userId).orderBy("createdAt", "desc")` require composite indexes.
  - `FirestoreNotificationStore` (`user_notifications`): `.where("userId", "==", userId).orderBy("createdAt", "desc")` requires a composite index.
  - `FirestoreSeekerStore` (`seekers`), `FirestoreSeekerSubmissionStore` (`seeker_submissions`), `FirestoreNotificationStore` (`admin_notifications`), `FirestoreConfigStore` (`app_config`), and `FirestoreGitHubConnectionStore` (`app_integrations`) do not combine inequality/equality filters with `orderBy` on another field.
- **OBSERVED:** No `firebase.json` or `.firebaserc` exists in the repository root.

---

## Part C — Implementation Report

- **Modified (1 file):** `firestore.indexes.json`
- **Created (1 file):** `docs/implementation/2026-12-22-firestore-composite-indexes-unitadmin.md`
- **Deleted:** None.
- **Application code, queries, Yet Vast Auth, `vmv_units`, and `vmv_seekers` logic:** Untouched.

Added 5 composite indexes (`queryScope: "COLLECTION"`, which applies to both root collections and unit-scoped subcollections `units/{unitId}/{collection}`):
1. `profiles`: `isDeleted ASC`, `createdAt DESC`
2. `profiles`: `isDeleted ASC`, `status ASC`, `createdAt DESC`
3. `document_submissions`: `status ASC`, `createdAt DESC`
4. `document_submissions`: `userId ASC`, `createdAt DESC`
5. `user_notifications`: `userId ASC`, `createdAt DESC`

Preserved existing `vmv_seekers` indexes unchanged:
1. `vmv_seekers`: `unitId ASC`, `yvUserIdNormalized ASC`
2. `vmv_seekers`: `unitId ASC`, `emailNormalized ASC`

---

## Part D — Verification

- **JSON & Schema Validation (PowerShell `ConvertFrom-Json`):** Passed — `VALID: 7 composite indexes, 0 duplicates`. All `collectionGroup`, `queryScope`, `fieldPath`, and `order` values validated against Firestore index schema.
- **Not run:** `typecheck`, `test`, `lint`, `build` were not re-run because zero application source files were modified (only `firestore.indexes.json` and this documentation record).
- **Production deployment:** Not yet executed. Error is **not** resolved in production until deployed and all required indexes show **Enabled** in Firebase Console.

---

## Part E — Remaining Work

1. Deploy indexes to `vmverse-prod`:
   ```bash
   firebase deploy --only firestore:indexes --project vmverse-prod
   ```
   *(Note: `firebase.json` and `.firebaserc` are not currently present in the repo root; ensure Firebase CLI has `"firestore": { "indexes": "firestore.indexes.json" }` configured in the deploy directory before running.)*
2. Wait in **Firebase Console → Firestore Database → Indexes** until these indexes reach **Enabled**:
   - `profiles`: `(isDeleted ASC, createdAt DESC)` — required for Candidate Profiles tab default load
   - `profiles`: `(isDeleted ASC, status ASC, createdAt DESC)` — required for Candidate Profiles status filter and Public Feed
   - `document_submissions`: `(status ASC, createdAt DESC)` and `(userId ASC, createdAt DESC)`
   - `user_notifications`: `(userId ASC, createdAt DESC)`
   - `vmv_seekers`: `(unitId ASC, yvUserIdNormalized ASC)` and `(unitId ASC, emailNormalized ASC)` (preserved)
3. Retest the Candidate Profiles tab for unit `vmv1test` once the indexes report **Enabled**.
