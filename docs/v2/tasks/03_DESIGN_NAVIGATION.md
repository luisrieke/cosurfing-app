# 03_DESIGN_NAVIGATION: Shared UX
Dependencies: WP0.
Candidate files (inspect actual paths first): app/_layout.tsx, src/components/SiteHeader.tsx, existing tokens.
Scope: Implement responsive navigation and shared components behind flags, preserve all routes and desktop/native access; reserved slugs before new routes.
Acceptance: Keyboard, contrast, reduced motion, route regression, mobile/native smoke.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
