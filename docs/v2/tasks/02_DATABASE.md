# 02_DATABASE: Shared foundation
Dependencies: WP0.
Candidate files (inspect actual paths first): supabase/migrations, supabase/tests/database, src/lib/queries.ts and types.
Scope: Coordinate additive schema contracts from DATABASE_SCHEMA; assign migration IDs per package, RLS/grants and indexes, idempotent private backfills. Do not create all speculative tables at once.
Acceptance: Local replay, pgTAP and baseline integrity; no destructive SQL.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
