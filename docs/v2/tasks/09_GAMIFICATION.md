# 09_GAMIFICATION: WP8
Dependencies: WP2/3, observation contract.
Candidate files (inspect actual paths first): existing points/levels/gamification, new ledger/badges/challenges/bounties.
Scope: Keep points/streaks/Local Guides; city expert quality threshold; discovery badges, missions, extra credits for verified undiscovered places, bounties for missing data; server ledger idempotent, no client grants.
Acceptance: Concurrency/no double award, no negative balance, spam limits, existing points unchanged.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
