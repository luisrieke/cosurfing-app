# 01_DATA_SAFETY: WP0
Dependencies: None.
Candidate files (inspect actual paths first): supabase/config.toml, seed.sql, .github/workflows/ci.yml, src/lib/reservedSlugs.ts, SEO edge.
Scope: Human gates in DATA_MIGRATION_PLAN; verify staging host, restore counts, sanitized migration history, no production MCP or cron/email; local replay; reserved slug guard preserving existing cities; CI local only.
Acceptance: Evidence recorded; no production access; collision tests and CI green before feature work.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
