# 06_SCRATCH_MAP: WP6
Dependencies: WP2.
Candidate files (inspect actual paths first): src/components/map/*, app/passport.tsx.
Scope: Derive countries/cities from visits, local H3 or equivalent cells from place coordinates, animate unlock, historical labels, share opt-in aggregate only; licensed map assets.
Acceptance: Web/native parity, no private data leak, deterministic counts and accessible list.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
