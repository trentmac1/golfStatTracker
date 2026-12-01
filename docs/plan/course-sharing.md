# Shared course data (plan addition, Oct 2026)

Green, tee, front/back, par and stroke-index edits are shared between everyone using the app.

Decisions (Trent):
- The server runs on the Raspberry Pi, behind a Tailscale Funnel on port 8443. The Pi's existing funnel stays on 443.
- Edits go live straight away. There is no approval step.
- Anyone using the app can edit, with no passcode.

How it works:
- `webapp/js/coursemerge.js` holds the merge rules, used by both the app and the server. Each field has its own timestamp and the newest edit wins. A rough green from On green never replaces a placed one.
- `webapp/js/share.js` connects the app to the server:
  - **Update courses** in the Backup tab.
  - **Update green and tee locations** on a course's screen.
  - Adding a course from the map pulls shared edits.
  - Leaving the map editor pushes edits quietly.
- `pi/course-server/` is plain Node with no packages. It validates edits (within 6 km of the course), allows only the app's origin, and limits writes to 120 per hour per address. It keeps every version, and `restore.mjs` undoes a bad edit.
- Not shared: rounds, shots, rating and slope, hole lengths, green outlines and slopes, and GolfCourseAPI data (its terms forbid redistribution).

Status: live. The server is `https://rolls.tail2ff631.ts.net:8443`, built into the app (`COURSE_SERVER` in `webapp/js/config.js`) from version 0.3.2. Checked from GitHub Actions on 13 Oct 2026: health returns 200, CORS works for the app's origin, and there were 0 courses. To re-check, run the "Check course server" workflow. It writes its result to the `server-check` branch.

Since app 0.9.5, search also lists courses from the server (`GET /api/courses?q=`) and players can add a course that isn't on any map: see [course-search.md](course-search.md).
