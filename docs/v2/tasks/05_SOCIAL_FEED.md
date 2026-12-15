# 05_SOCIAL_FEED: WP3/4
Dependencies: WP1/2.
Candidate files (inspect actual paths first): app/feed.tsx, photo upload, ReportButton, admin queues, account deletion.
Scope: Photo/check-in feed with cursor pagination, following/discover/nearby selected city, optional text, follows and blocks, private media, moderation and deletion. No mandatory rating.
Acceptance: Two-user visibility, EXIF test, report and deletion E2E, empty states.
Safety: read root AGENTS.md and docs/v2; no production DB access, admin_tasks writes, main changes or publication. No implementation before WP0 evidence. Work on isolated feature branch, coordinate shared files/migrations with orchestrator, run applicable tests and update PROGRESS.md with evidence and blockers.
