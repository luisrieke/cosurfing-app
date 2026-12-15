# 07_COLLECTIONS: WP5
Dependencies: WP1.
Candidate files (inspect actual paths first): app/c/*, profile, seo.ts, sitemap.ts.
Scope: Ordered playlists with cover/notes, private default, publish/share stable URL, save places; optional private favorites import without modifying favorites.
Acceptance: Public anonymous share works; private noindex and no RPC leak; reorder tests.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
