# BPWI App: Navigation Revision Plan

Prepared by Claude · December 11, 2026

## Summary

Keep the direction of the uploaded proposal: a four-tab Operations Monitor, a standalone Pavia Plant page, an Analytics page, one home for Sites & Wells, and a grouped Setup screen. Change how it is built: fix the existing defects first, redirect old links before removing tabs, and drop work the code does not need.

This plan is based on the uploaded review and a code reading of the repository at commit `fc85e41`. The original proposal was not available, and the app was not run.

## What changes from the uploaded proposal

| Uploaded position | Revised position |
| --- | --- |
| `?log=1` needs new auto-open support | Reuse the existing `openReadingOnMount` prop |
| Mount `SetupHealthBanner` in Setup | Do not mount it. The Monitor alert bar already shows setup health to admins |
| Add a System sub-tab to avoid a one-tab group | Group Audit Log with Users & Roles |
| Decide whether viewers get read-only Analytics | Redirect viewers, which keeps current access |
| Inline Pavia tab is a true duplicate | It differs in date handling, so fix that first |
| Redirect legacy `?tab=` links on `/operators` | Not needed: that page never read `?tab=` and no such links were found in the code |

## Phase 1: Fix existing defects

These are safe to ship before any navigation change.

- **Pavia date context.** In `app/pavia-plant/page.tsx`, load schedule assignments for the selected date (`anchorDate`), not today.
- **Scheduler button.** The Monitor shows "Log meters" to schedulers, who cannot log readings. Keep the reminder for them, but show the button only to users who can log (admin, operator, manager).
- **Command Palette permissions.** Pass the asset-edit permission into `buildQuickActionCommands`. Show Manage Sites and Manage Gensets only when it is true. Keep Org Chart visible to all managers, since it currently shares the same condition.

**Done when:** a past-date Pavia page uses that date's crew, a scheduler sees no dead button, and an ungranted manager sees no Manage commands.

## Phase 2: Create the Analytics page

Ship the new page, the redirects and the tab removal together.

- Add `app/analytics/page.tsx` with two tabs, KPIs & Fuel and Water Loss. Load only what they use: operators, areas, shift types, user profiles, saved locations and the organization name.
- Gate it with `canVerifyActivity`. Send signed-out users to `/login` and everyone else without access to `/activities`.
- In `app/activities/page.tsx`, redirect before the database queries run.
- Add `/analytics` to `lib/nav-title.ts`, the sidebar and the Command Palette. Update the two palette links that point to `/activities?tab=…`.
- Move the water loss trend off the Monitor's "Open Job Orders" card. Show it on Analytics if it is still wanted.

| Old link | Who | Goes to |
| --- | --- | --- |
| `/activities?tab=kpis&d=…` | Can verify | `/analytics?tab=kpis&d=…` |
| `/activities?tab=water-loss&d=…` | Can verify | `/analytics?tab=water-loss&d=…` |
| Either link above | Cannot verify | Monitor feed, as today |

**Done when:** old bookmarks keep their date, operators and viewers cannot open Analytics, and no redirect loops.

## Phase 3: Make Pavia Plant standalone

- Point the Monitor's "Log meters" button to `/pavia-plant?log=1`.
- Read `log=1` on the Pavia page, pass `openReadingOnMount`, then remove the parameter so a refresh does not reopen the form.
- Redirect `/activities?tab=pavia-plant&d=…` to `/pavia-plant?d=…`.
- Remove the inline tab and its unused state. Keep the Monitor's Pavia queries, which still drive the summary card and reminder.

**Done when:** the button opens today's reading form in one click, refresh does not reopen it, and the Monitor shows the saved reading on return.

## Phase 4: Simplify Setup

- Remove the Gensets tab from Setup, along with its gensets and saved-location queries. `/sites?tab=gensets` becomes the only place to manage them.
- Rename "Activity log" to "Audit Log".
- Group the remaining tabs as below. Hide the second row of tabs if a group ever has only one view.
- Keep the sign-up domain setting under Users & Roles.
- Delete the unused `SetupHealthBanner.tsx`.

| Group | Tabs |
| --- | --- |
| People | Operators, Department heads |
| Scheduling | Shift types, Areas & leave, Holidays |
| Access & Audit | Users & roles, Audit Log |

**Done when:** every former Setup function is still reachable and gensets can be managed from Sites & Wells.

## Phase 5: Reorganize navigation

Use four groups in the office sidebar, filtered by role as today:

- **Daily Operations:** Monitor, Schedule, Standby
- **Assets & Maintenance:** Sites & Wells, Pavia Plant, PM Plan, Inventory
- **Reports & Analytics:** Accomplishment Reports, NWRB, Analytics
- **Team & Setup:** Generate, Requests, Org Chart, Setup

Leave the field operator's drawer and bottom bar unchanged. Check the sidebar on a 768px-high screen; it already scrolls, so the goal is easy scanning.

**Done when:** each role sees only permitted links and the correct item is highlighted on every page.

## Testing and release

Ship each phase as its own pull request, in order, so any one can be reverted. For each:

1. Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:ui` and `npm run build`.
2. Update the affected tests, including navigation, command search, page titles, Setup and Monitor.
3. Click through as admin, scheduler, manager with and without an edit grant, operator and viewer.

## Decisions to confirm

| Decision | Plan assumes |
| --- | --- |
| Do KPIs and Water Loss need their own page? | Yes |
| Replace Standby with Sites on the office mobile bottom bar? | Yes, accepting one extra tap for after-hours call-sheet lookups |
| Use the four sidebar groups above? | Yes |
