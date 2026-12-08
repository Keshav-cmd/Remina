# REMINA — Patch Log

Every change to the app is recorded here, newest first. Format: date · files touched · what changed · why.

**Current release: Patch 1.4.0**

---

## Patch 1.4.0 — 2026-12-08 — Installable & reminders

**Files:** `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, `sw.js`, `icons/` (new: SVG source + 192/512/maskable PNGs), `README.md`, `patch.md`

- **Installable**: new `manifest.webmanifest` (name, `./` scope/start URL, standalone display, `#f9f7f2` background, icons reusing the existing favicon leaf artwork at 192/512 plus a maskable 512). The link is injected at runtime **only on http(s)** — `file://` (and therefore the Android APK wrapper) never sees it.
- **Service worker**: new `sw.js` — cache-first for same-origin GETs, app shell precached, `navigate` requests fall back to cached `index.html`, and the versioned cache name (`remina-cache-1.4.0`) is bumped with each patch while `activate` purges older `remina-*` caches. Registered only on http(s), on `load`, wrapped in try/catch; a `controllerchange` reload (guarded, one per session) picks up new versions — first installs never reload-loop, and the APK path never registers.
- **Due count in the tab title**: the document title now reads `(4) Remina` style — `(<due>) <view> — Remina` whenever reviews are pending (remaining today + overdue), plain otherwise.
- **First-open banner**: a due-day banner above the page heading shows on the first open of each day (`remina.banner-shown.v1`) while reviews are due — “N review(s) due today” with **Open queue** and a dismiss that stays dismissed for the rest of the day. Styled for all three themes (ivory/green, glass, champagne) and mobile (hint line hidden, 42px+ targets).
- **Opt-in reminders**: Settings → **REMINDERS** gained *Remind me daily* (`remina.reminders.v1`), available only where `Notification` + service worker exist. Granting permission arms a once-per-day nudge (`remina.notified.v1`) — `SWReg.showNotification` first, constructor fallback — sent while the app is open. The UI is honest everywhere: unsupported browsers get a disabled toggle + explanation; the fine print states plainly that web reminders are unreliable on iOS (Home Screen Safari often stays silent) and that **true scheduled reminders belong to the Android APK’s native layer** — deliberately not built here.
- New CSS: `.due-banner` system + per-theme overrides + mobile rules. Tests: `pwa`, `pwa-file`, `banner-reminders` scenarios (manifest injection, SW registration + reload guard, file:// skip, banner lifecycle, title count, honest reminder copy) — 25/25 green.

---

## Patch 1.3.0 — 2026-12-08 — UX & accessibility

**Files:** `app.js`, `styles.css`, `README.md`, `patch.md`

- **Undo**: toasts for *checking off a review* and *deleting an entry* now carry an **Undo** button for ~5 seconds. Delete keeps the removed entry and its completions (and deferrals) in memory and restores them on undo — the confirmation dialog stays as the first step.
- **Reduced motion**: a `@media (prefers-reduced-motion: reduce)` block short-circuits every transition and keyframe (row flash, hover lifts, dialog/sheet slide-ins, toast) and turns off smooth scrolling.
- **`t` shortcut**: jumps to today in the calendar view (never while typing in an input, never with a dialog open). Documented in the guide dialog's new *Shortcuts* line (with `n` / `/` and `Esc`) and the README table.
- **Subject management**: Settings → **Manage subjects** lists every subject with its topic count. **Rename** updates all entries case-insensitively (fixes "biology" vs "Biology" in one move, and follows the last-used subject); **Merge** folds one subject into another; selecting a subject opens a **per-subject view** listing its topics with *done / due / overdue* count chips.
- **Light day**: Settings gained an optional **Daily review cap** (`remina.daily-cap.v1`). Reviews beyond the cap roll to the next day, persisted as `data.deferred[reviewKey] = 'YYYY-MM-DD'` — deferred reviews show on their new day everywhere (calendar, day panel, queue) and never count as overdue on their original date. Answering **Not today** on the daily pace question now offers a *Move to tomorrow* button that defers the whole day's remaining reviews the same way.
- **Entry links**: entries have an optional URL (notes, video, source) — `http://`/`https://` only, validated on save and re-checked on render. The details dialog shows it as an external link (`target="_blank" rel="noopener noreferrer"`).
- New CSS: toast action button (pointer-events fix), subject dialogs and count chips, cap control, link card, `<kbd>` styling, reduced-motion block — all three themes plus mobile (stacked subject rows, 44px targets).

---

## Patch 1.2.0 — 2026-12-08 — Scheduling engine

**Files:** `app.js`, `styles.css`, `README.md`, `patch.md`

- **Centralized schedule**: one `SCHEDULE = { fixed:[3,7,15,30], repeatEvery:30 }` constant plus `isReviewOffset()` / `offsetsBetween()` helpers now drive everything that used to hardcode `[3,7,15]`, `[3,7,15,30]`, and `/30` (calendar generation, `nextReview`, overdue logic, `toggleReview` validation, the entry-form date preview). Behaviour is unchanged — verified against the old algorithm before and after.
- **Overdue catch-up**: missed reviews no longer pile up as individual overdue rows. Each topic with missed reviews shows **one** queue row labelled *"Catch up · N missed"*; checking it marks every missed review done (today's date) and re-anchors future reviews to today via a new optional `entry.anchorDate` (defaults to `studyDate`; `studyDate` itself never changes). `overdueCount()` now counts topics with catch-ups, not individual missed reviews — the stat caption, day-panel alert, and nav badge follow.
- **Retire / mastered**: the entry details dialog gained **Mark as mastered** (`entry.retired = 'YYYY-MM-DD'`), which stops all future reviews, with **Restore reviews** to un-retire. Mastered entries stay in the study log with a small `MASTERED` tag and show `—` as their next review.
- **Recall rating**: checking off a review now offers an inline *"How was it? Easy · OK · Hard"* choice on the row (optional — defaults to OK if ignored). The rating is stored next to the completion date (`completed[key] = { date, rating }`; date strings and legacy `true` still readable). **Hard** adds one extra review 2 days later in `entry.extraReviews` (as dates) — extras appear on the calendar and in the queue like normal reviews, labelled *extra review*.
- **Stats**: the review queue view gained a stats card with the **current streak** (consecutive days with ≥1 review done, computed from completion dates — a day with zero reviews *due* is neutral and never breaks the streak) and a **16-week review heatmap** (GitHub-style grid, title tooltips per day, light and Obsidian gold palettes).
- New CSS for the stats card, heatmap, inline rating bar, catch-up rows, and `MASTERED` tag — all three themes plus mobile (stacked stats, horizontally scrollable heatmap, 44px rating buttons).

---

## Patch 1.1.3 — 2026-12-08 — Data safety

**Files:** `app.js`, `index.html`, `styles.css`, `README.md`, `patch.md`

- **Schema version + migration**: saved data now carries a `version` field (current: 2). A `migrate(saved)` function runs from `loadData()` and upgrades older data step by step — data without `version` is version 1 — then saves the result back so the upgrade only happens once. Data written by a *newer* release is passed through untouched rather than mangled.
- **Unreadable data is never silently overwritten**: if the stored JSON fails to parse or validate, the raw string is copied to a timestamped `remina-recovery` key **before** falling back to the example entry, and a toast explains that a copy was kept (never written empty over an existing copy). Entries dropped during validation also trigger a recovery copy.
- **Day rollover**: `today` is no longer frozen at startup. A new `refreshToday()` recomputes it and re-renders everything (calendar, day panel, greeting, pace question, nav badges) when the date changes — called on `visibilitychange` (when visible), on `focus`, and on a 60-second interval.
- **Export / import backup**: new **Settings** dialog (gear button in the top bar, reachable on mobile and desktop) offers **Download backup** (`remina-backup-YYYY-MM-DD.json` with data, name, theme, last subject, and version) and **Import backup** (file picker → validate → `migrate()` → summary dialog: *"X entries, Y completed reviews. Replace or merge?"*). Replace swaps everything in; Merge unions by entry `id`, keeping the newer version (entries gained an `updatedAt` field for this). If a `remina-recovery` copy exists it is offered as a download in the same place.
- **Timestamped completions**: `data.completed[key]` now stores the `'YYYY-MM-DD'` the review was checked off instead of `true`. Migration converts existing `true` values to the scheduled date of that review (best available guess), and every reader treats any truthy value as done, so old and new values coexist safely.
- Added `#i-gear`, `#i-download`, `#i-upload` SVG symbols; settings-dialog styling in all three themes plus mobile bottom-sheet rules (full-width action rows, 46px buttons, odd trailing button spans the row).

---

## Patch 1.1.2 — 2026-11-20 — Mobile quick-add: topic field gets priority

**Files:** `styles.css`, `assets/screenshot-mobile.png`, `patch.md`

- **Fixed a mobile layout bug**: on phones (≤650px) the quick-add row gave the Subject field the same `flex:1` weight as the Topic field on a single row, so the subject took ~218px while the topic was starved to ~57px (topic:subject ratio 0.26 at 390px). Topic is the priority field — it now gets its own full-width row (~338px), with Subject + Log it sharing the row beneath.
- Added `min-width:0` to `.qa-select` so it no longer forces wrapping onto its own row on very small screens (320–360px).
- Tablet/desktop layouts untouched: topic stays dominant with a compact 156px subject column.
- Recaptured `assets/screenshot-mobile.png` (Obsidian theme) with the fixed layout for the README.


## Patch 1.1.1 — 2026-11-20 — Clean wordmark release

**Files:** `index.html`, `styles.css`, `patch.md`

- Recorded the current mobile-first version of REMINA as **Patch 1.1.1**.
- Removed the leaf logo mark from the left of the **remina.** name in the sidebar.
- Kept only the clean `remina.` wordmark for a simpler, more minimal brand header.
- Removed the now-unused `.brand-mark` styles from `styles.css`.
- The browser favicon remains unchanged; only the logo beside the sidebar name was removed.

---

## Patch 002 — 2026-11-19 — Mobile first-class upgrade

**Files:** `styles.css`, `index.html`, `app.js`

**Goal:** make the app as good on phones as it is on desktop. Desktop (>900px) is untouched — every rule added is scoped inside `@media (max-width:900px)` / `(max-width:650px)` / `(hover:none)` / landscape blocks.

### What changed

**Navigation → bottom tab bar (phones ≤650px)**
- The sidebar is re-purposed as a fixed **bottom tab bar** (Calendar / Study log / Review queue), like a native app: icon above label, active pill highlight, review-count badges kept, frosted blur background, `env(safe-area-inset-bottom)` padding for notched phones.
- `.content` gets bottom padding so nothing hides behind the bar; `#dayPanel` gets `scroll-margin` so tapping a calendar day scrolls the day panel fully into view.
- Tablet (651–900px) keeps the horizontal sidebar, unchanged.

**Sticky topbar (≤900px)**
- The topbar (Saved label, help, theme, avatar) is now `position:sticky` with a backdrop blur, so theme/help/name stay reachable while scrolling.

**Dialogs → bottom sheets (≤650px)**
- Dialogs (theme picker, name ask, entry form, details, guide, delete) dock to the bottom, full width, rounded top corners, with a grab-handle pill, `92dvh` max height, internal scrolling, and safe-area bottom padding.
- Action buttons become a full-width 2-column grid, min-height 46px; single-button rows span the full width.

**Touch targets enlarged (≤650px)**
- Review **check buttons 22→26px plus an invisible ±11px hit area** (≈48px effective) — marking a review complete is the core morning action.
- Help/avatar buttons, table edit/delete buttons, month arrows, Today button, queue filters, review-footer links, empty-day links and the "what should I call you?" link all get bigger boxes or expanded hit areas (44px-class).
- `touch-action:manipulation` on buttons (no double-tap-zoom lag); tap-highlight removed; `@media (hover:none)` resets hover transforms so buttons don't stay "lifted" after a tap.

**iOS/Android input behavior**
- All text inputs (quick-add topic, subject, search, entry form, name form) use **font-size:16px on phones** — this stops iOS Safari from auto-zooming the page on focus. Inputs are 46px tall.
- `-webkit-text-size-adjust:100%` added globally; `100dvh`/`92dvh` used (with `vh` fallback) so mobile browser chrome doesn't clip the layout.

**Readability & layout fixes (≤650px)**
- Stat-card captions wrap to two lines (9px) instead of being clipped with ellipsis at 8.5px; cards grow to fit.
- Daily pace question ("Yes, let's study / Not today") buttons become two thumb-sized 40px halves of the row.
- Toast is centered full-width and floats **above the bottom tab bar**.
- Queue rows re-gridded for the larger check button.

**Theme-color sync (`index.html` + `app.js`)**
- The browser's `theme-color` meta now matches the active theme (paper `#f9f7f2`, frost `#eef3ee`, obsidian `#131316`) — the phone's URL bar/status bar tints with the theme. Applied in the inline boot script (no flash) and in `applyTheme()`.
- Viewport meta gains `viewport-fit=cover` so safe-area insets work.

### Not changed
- All desktop styling, the greeting system, the first-visit flow (theme picker → name), data model, scheduling logic, themes' color systems, the logo/brand mark.

---

## Patch 001 — 2026-11-19 — Rollback to the "greetings" state

**Files:** `app.js`, `index.html`, `styles.css`, deleted `assets/logo.png`, `assets/logo.svg`, `assets/logo-editorial.svg`

Rolled the app back to the state right after the greeting system was built, per request:
- Logo restored to the original inline CSS/SVG leaf mark + data-URI favicon; all generated logo files deleted.
- Theme picker order restored (Modern Editorial → Frosted Glass → Obsidian & Champagne), "Founder's Choice" badge and Obsidian-first ordering removed, default button back to "Keep it simple" (editorial).
- Obsidian-as-default landing reverted; app opens in Modern Editorial unless a theme was chosen.
- Greeting emojis restored (☀️ 🌤️ 🌙 ✨) — the removal was undone.
- Kept: greeting system, first-visit flow (**theme selection → then name**), daily pace question, "Saved" label, "Keshav" example, Keshav Jha founder credit.

---

## Baseline (pre-patch-log)

REMINA spaced-revision app as it stood before this log started: daily study log; reviews scheduled at days 3, 7, 15, 30 then every +30 days; calendar + day panel + study log + review queue views; three themes; first-visit theme picker then name dialog; warm time-of-day companion greetings; localStorage persistence ("Saved"); single "Example" seed entry; credit to Keshav Jha (Founder, CEO & the entire C-suite).
