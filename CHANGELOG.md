# Changelog — x360-netplay

Generated from git history on 2026-11-04. `git log` stays the source
of truth; this file is the readable summary.

## v0.1.2 — 2026-12-15

- Remove arbitrary `?hostAddress=` override on `DELETE /DeleteSessions` so callers can only delete sessions for their own observed client IP.
- Enforce host/caller IP ownership on session create/upsert, `/modify`, `/migrate`, `/leave`, and `DELETE /:sessionId` (with optional `NETPLAY_INTERNAL_TOKEN` support for trusted internal services).
- Fix `Session.join()` slot capacity enforcement and XUID deduplication, and fix `Session.leave()` `Map.get()` lookup so leaving private/public/absent players accounts slots accurately.
- Store and filter `XONLINE_NAT_*` compatibility (`strict x strict` and `strict x moderate` refused across distinct networks, with same-LAN exception and fail-open on unknown) on search and join.
- Harden XLast filter evaluation against malformed/unknown operators, missing attributes, and corrupt compressed payloads; configure Express `trust proxy` safely instead of unrestricted `true` and use Express `@Ip()`.

## v0.1.0 — 2026-11-04

- docs: README + protocol + deploy only; PRDs move to openpak/prds
- docs: drop time-stamped status notes
- docs: standardise README and docs layout
- docs: exclude emulator-only API from OpenPak integration
- docs: scope netplay API evaluation for OpenPak
- Apply helmet only to frontend
- Fix Persistence spelling
- Redesign frontend
