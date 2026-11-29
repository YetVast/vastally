# VastAlliance

**Development Shorthand:** `vastally`  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Milestone:** V0 Foundation  

VastAlliance is a personal bio-data profile management and administration platform under Yet Vast Solutions, providing flexible structured bio-data collection, central Yet Vast Auth Google sign-in, profile ownership enforcement, and administrative moderation.

---

## Shared Ecosystem Dependencies

Consumes official Yet Vast Solutions shared packages published from `yetvast/yetvast-auth` via the private GitHub Packages registry (`https://npm.pkg.github.com`):
- `@yetvast/auth@^0.3.0`: Central authentication contracts, origin-based identity discovery (`createYetVastAuthClient`), OAuth PKCE client, server JWKS verification, and central GitHub storage grant brokerage (`createGitHubStorageConnectIntent`, `getGitHubStorageStatus`, `brokerGitHubStorageToken`, `revokeGitHubStorageGrant`).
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
