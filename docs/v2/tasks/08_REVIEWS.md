# 08_REVIEWS: WP9
Dependencies: WP2; bounty integration WP8.
Candidate files (inspect actual paths first): place_facts, PlaceEvidence.tsx, Reviews.tsx, netlify/functions.
Scope: One-click yes/no/unsure, optional photos, freshness timestamp and targeted missing facts; AI draft from user's confirmed answers only, edit/approve before publishing; no fabricated facts. Preserve existing moderation and review scoring.
Acceptance: Unknown excluded, AI fixture and approval tests, negative answers rewarded equally, old review flow intact.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
