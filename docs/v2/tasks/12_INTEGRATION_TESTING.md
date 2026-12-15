# 12_INTEGRATION_TESTING: WP11
Dependencies: All relevant packages.
Candidate files (inspect actual paths first): seo.ts, sitemap.ts, public/robots.txt, CI, tests.
Scope: Preserve public SEO routes, add opt-in public profiles/collections, private noindex, canonical and sitemap snapshots; integration, accessibility, native/web smoke, data integrity and rollback review. No production release.
Acceptance: All TESTING gates evidenced, integration branch reviewed, human release approval still required.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
