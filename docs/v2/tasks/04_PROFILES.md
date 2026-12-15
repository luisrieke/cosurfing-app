# 04_PROFILES: WP1/2
Dependencies: WP0, shared contracts.
Candidate files (inspect actual paths first): app/u/[id].tsx, app/account/index.tsx, app/place/[slug]/index.tsx, auth and queries.
Scope: Extend profiles with handle/bio and private visit history; preserve UUID links; blocks; check-in uses existing distance verification, no raw GPS; historical self-reported visits and private idempotent review/speedtest backfill.
Acceptance: Old URLs work, RLS matrix, no GPS stored, private backfill count matches.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
