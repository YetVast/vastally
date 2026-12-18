# VMV – Vast Matches Verse (Vivaha Maha Vedhika)

**Platform:** VMV – Vast Matches Verse (`Vivaha Maha Vedhika`)  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Milestone:** V0 Foundation  

VMV – Vast Matches Verse (Vivaha Maha Vedhika) is a multi-unit matrimonial coordination and personal bio-data profile management platform under Yet Vast Solutions, supporting independent community units (such as VastAlly and VastAlliance), flexible structured bio-data collection, central Yet Vast Auth sign-in, profile ownership enforcement, and administrative moderation.

---

## Shared Ecosystem Dependencies

Consumes official Yet Vast Solutions shared packages published from `yetvast/yetvast-auth` via the private GitHub Packages registry (`https://npm.pkg.github.com`):
- `@yetvast/auth@^0.3.1`: Central authentication contracts, origin-based identity discovery (`createYetVastAuthClient`), OAuth PKCE client, server JWKS verification, and central GitHub storage grant brokerage (`createGitHubStorageConnectIntent`, `getGitHubStorageStatus`, `brokerGitHubStorageToken`, `revokeGitHubStorageGrant`).
- `@yetvast/github-storage@^0.1.0`: Shared server-only GitHub repository discovery, provisioning, file/tree CRUD, binary asset handling, rate-limit backoff, SHA conflict retry, and batch rollback adapter (`createYetVastCredentialProvider`), maintained in `yetvast-auth/packages/github-storage`.

Package downloads are authorized via `${NODE_AUTH_TOKEN}` specified in `.npmrc` according to `YVS-STD-2026-PKG-001`.

---

## Quality Verification Commands

All four engineering quality gates are verified and pass:

```bash
# 1. Automated Test Suite (Vitest)
npm test

# 2. Static Typecheck (TypeScript 5)
npm run typecheck

# 3. Linter & Static Analysis (Next.js ESLint)
npm run lint

# 4. Production Next.js Build
npm run build
```

---

## Isolated Test Database & Module `/test` Workflow

VastAlliance supports an isolated local/CI test database without touching production Cloud Firestore:

- **Configuration template:** Copy [`.env.test.example`](.env.test.example) to `.env.test` (or `.env.local`) for local development/CI. By default in development and CLI test workflows, persistence uses `data/test-db/vastally-test.json` (`VASTALLY_DB_MODE="local-test-db"`), or the Firebase Local Emulator Suite when `FIRESTORE_EMULATOR_HOST` is set.
- **Initialize and seed all modules:**
  ```bash
  npm run db:test:setup
  ```
- **Individual database commands:**
  - `npm run db:test:init` — initialize the isolated test database if missing.
  - `npm run db:test:seed` — idempotently seed fixtures for all modules (or pass `-- --module=profiles|seekers|submissions|seeker-submissions|settings`).
  - `npm run db:test:cleanup` — remove only seeded fixture records while preserving custom/unrelated records.
- **Admin `/test` UI workflows (dev/test environments only):**
  - Dashboard & unit config modules (`profiles`, `seekers`, `submissions`, `seeker-submissions`, `settings`): `/unitadmin/test?module=<module>` (linked from `/unitadmin`).
  - Both routes and `/api/admin/test-data` enforce admin RBAC, CSRF protections, environment checks, and fail closed if `NODE_ENV=production` or production database credentials are detected.

---

## Documentation Index

- [Architecture Overview](docs/architecture/ARCHITECTURE.md)
- [YVS GitHub Integration Architecture Audit](docs/architecture/integrations/YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md)
- [Yet Vast Auth Integration Specification](docs/auth/YETVAST_AUTH_INTEGRATION.md)
- [Profile Data Model & ID Generation](docs/data/PROFILE_DATA_MODEL.md)
- [Biodata Parser Accuracy Report](docs/data/VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md)
- [Authorization & Security Controls](docs/security/AUTHORIZATION_AND_SECURITY.md)
- [Implementation Status Tracker](docs/implementation/IMPLEMENTATION_STATUS.md)
- [Architecture Decision Records (ADRs)](docs/decisions/ARCHITECTURE_DECISIONS.md)
- [V0 Implementation Record](docs/implementation/2026-11-16-vastalliance-v0-foundation.md)
- [GitHub Storage Centralization & Migration](docs/implementation/2026-11-29-yvs-github-storage-centralization-and-vastalliance-migration.md)
- [Post-Implementation Technical Audits](docs/implementation/audits/VASTALLY_POST_IMPLEMENTATION_AUDIT.md)
- [Seeker Implementation Audit](docs/implementation/audits/VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md)
- [Document Extraction Plan & Implementation](docs/implementation/document-extraction/VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md)
- [Final Biodata Editor Implementation](docs/implementation/biodata-editor/VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md)
- [Biodata Review UX Improvement](docs/implementation/ux/VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md)
