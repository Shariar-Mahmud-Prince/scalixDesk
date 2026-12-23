# ScalixDesk product and engineering review

## Product decision

Prioritize dependable daily task delivery, readable mobile workflows, and fast
recovery from failures. The app already includes boards, planning documents,
finance, payroll, work logs, chat, notifications, and administration. This pass
improves those workflows without introducing another major product area.

## Implemented improvements

| Area | Issue found | Result |
| --- | --- | --- |
| Dashboard | A failed initial request left the loading skeleton on screen indefinitely. | A clear error and retry action replace the skeleton after failure. Status totals also include tasks in review. |
| Project tasks, notifications, work logs, and chat | Failed requests could appear as an empty workspace or conversation. | Dedicated retry states distinguish unavailable data from a successful empty result. Existing data stays visible during background failures. |
| Personal boards | Calendar selection rendered the table view. | The calendar renders correctly and respects task filters. |
| Calendar | Tasks after the first three on a date were hidden behind noninteractive text. | Expand/collapse controls make every task reachable. |
| Mobile calendar | Seven narrow columns obscured task titles. | A monthly agenda shows full titles, assignees, status, and priority on small screens. Desktop retains the month grid. |
| Global search | Arrow-key selection had no visible indicator; failures looked like no matches. | Selection is visible and announced through combobox/listbox semantics. Failed searches offer retry. Pending searches cannot execute stale results. |
| Dialogs and task details | Keyboard focus could remain behind an open overlay. | Shared focus handling traps Tab navigation, restores the trigger, locks body scrolling, and handles stacked dialogs. Image previews use the same handling. |
| Navigation | Lazy page loading could replace the application shell. | A route-level loading boundary keeps navigation available. Login redirects preserve query strings and URL fragments. |
| Saved filters | Corrupt stored data could break rendering; presets remained when switching to a board without saved filters. | Stored presets are validated and reset per storage key. Personal boards use separate preset keys. |
| Feedback and accessibility | Toasts could overlap mobile navigation and were not announced. | Toasts sit above navigation and use status/alert roles. View toggles expose their selected state; reduced-motion preferences are respected. |
| Permissions copy | Personal boards claimed status was editable even when disabled by policy. | The message reflects the workspace setting. Server task permissions continue to control actions. |
| Development | Every backend test required database provisioning, including unit tests. | Unit and integration projects run separately. Root scripts support fast unit checks and full verification. |
| Local configuration | Windows reserved the default API port; test credentials required editing local files. | The frontend accepts an API proxy target. Tests accept a connection override and an optional trusted MySQL public-key file. Existing defaults remain supported. |

## Verification

- Frontend: 42 tests, including new regressions for focus, search, failed dashboard
  requests, calendar overflow, and corrupt saved presets.
- Backend: 55 unit tests and 12 database-backed integration/security tests.
- TypeScript checks for both workspaces.
- Production builds for both workspaces.
- Browser checks with disposable fixtures in `scalixdesk_test`: sign-in,
  dashboard, command selection, personal board/calendar, overflow expansion,
  mobile agenda at 390px width, task drawer focus, planning and finance tabs,
  daily work logs, team chat, profile settings, administration, notifications,
  and the locked vault entry screen. No browser console errors appeared during
  the final navigation checks.

The review used local services and isolated test data. It did not publish a
release or modify production data. Existing changes to `docker-compose.dev.yml`
and the deleted TypeScript build-info file were preserved.

## Next product investments

1. Measure activation: time from first sign-in to first created/completed task,
   weekly active contributors, and completion of daily work logs. Use those
   measurements to choose the next substantial feature.
2. Establish browser end-to-end coverage for member and administrator journeys,
   especially planning revisions and payroll approval transitions.
3. Benchmark large teams and projects before choosing pagination or list
   virtualization thresholds. The current fixtures do not establish production
   capacity.
4. Validate Android push delivery, background behavior, device accessibility,
   outbound email, and deployment recovery in their actual environments. These
   were outside the local browser verification.

These are follow-up validation and product investments, not claims of completed
native-device testing, load testing, or exhaustive manual coverage of every
feature and permission combination.
