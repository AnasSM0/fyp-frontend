# HirdUp Linear-style Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle every HirdUp screen into one restrained, Linear-style work tool (Mona Sans, dark by default, violet only for action and selection), shipping the demo path first.

**Architecture:** Remap the existing CSS tokens in `src/app/globals.css` to the new values, so untouched code moves at once. Rebuild the shared kit in `src/components/ui/` and one `AppShell` used by the student, recruiter and admin layouts. Then move screens over in groups. Cut 1 (Tasks 1–13) is the demo path and must be mergeable on its own. Cut 2 (Tasks 14–17) covers the remaining screens.

**Tech Stack:** Next.js 16.2.6 App Router (Turbopack), React 19, Tailwind v4 (`@theme` tokens), next-themes, lucide-react, framer-motion 12, Playwright (UI suite `playwright.ui.config.ts` on port 3101; unit tests in `e2e/unit` via `playwright.config.ts`).

**Spec:** `docs/superpowers/specs/2026-12-21-linear-style-redesign-design.md`. The visual reference is `docs/superpowers/specs/2026-12-21-linear-style-mockup.html`; open it in a browser. The spec wins where they differ.

## Global Constraints

- **Branch:** work on `linear-redesign` (branched from `509ff74`, which has the admin module). Commit after every task. Never push.
- **Dependencies:** no new runtime dependency. Mona Sans comes from `next/font/google` (`Mona_Sans`). Icons stay on `lucide-react`.
- **Scope:** no backend, API or data-model change.
- **Colour:** violet may touch only primary buttons, the active nav icon and selected treatment, focus rings, selected rows, the score bar, ticks and text links. Never headings, tags, avatars, backgrounds or decorative icons. Status colours appear only for real states, and on the glyph, not on the label text.
- **No gradients** except the ScoreBand fill and the landing product-picture fade. Both wrappers carry `data-allow-gradient`.
- **Type:**
  - Weights are 400, 500 and 600; never above 600. Sentence case. No `uppercase`, no tracking above 0.05em.
  - App body is 14px.
  - All numbers use `tabular-nums`.
  - IBM Plex Mono only in the code editor, code samples, IDs (`HU-0482`) and question numbers (`Q1`).
- **Shape:**
  - Buttons and inputs: 6px radius; heights 26px (sm), 30px (md), 38px (lg).
  - Panels: 8px radius. Dialogs, menus and the product picture: 12px.
  - Full pills only for counters, neutral chips and the theme switch.
- **Motion:**
  - 120–160ms colour and opacity transitions with `--ease-out`; press feedback `scale(0.98)`.
  - Never `transition-all`. No count-ups, rings or scroll reveals on app screens.
  - `prefers-reduced-motion` means nothing moves.
- **Copy:**
  - No em dashes, no exclamation marks, no "Stop X. Start Y." or "It's not X, it's Y".
  - None of: unlock, journey, DNA, seamless, elevate, supercharge, empower, cutting-edge, next-level.
  - No developer notes such as "Backend unavailable…" or "Demo fallback mode…". Sample data keeps a neutral "Sample" marker.
- **Protected strings:** keep these exact visible strings and selectors (full list in the spec under "Protected strings"). Before renaming any visible string, run `rg -n "<string>" e2e qa`.
  - Nav labels, including `Recruiter Requests` and `Profile Visibility`.
  - `Search`, `Invite to Interview`, `Send Interview Request`, `Publish Profile`, `Sign Out`, `Start as Student`, `Hiring? Start as a recruiter`.
  - Placeholder `e.g. AI ML FastAPI RAG`.
  - `#email`, `#password`, `aside`, `header`, `main`, `#app-main`, `div.bg-rose-50`, `getByRole("switch")`.
- **Tests:**
  - Only tests that assert old visual values may change: `tokens.spec.ts`, `kit.spec.ts`, `shell.spec.ts`, the `landing.spec.ts` and `smoke.spec.ts` headline checks, and the `expectCleanScreen` violet value.
  - Label, flow and a11y tests must pass unchanged.
- **Contrast:** text passes 4.5:1 on its own background in both themes. Light `--color-text-muted` is `#6B6C74`, not the spec's `#74757D`, which measures about 4.2:1 on `#F6F6F8`.
- **Per-question marks** stay out of 100: ticks fill `round(score / 10)`, and the number shows as stored (`79/100`).
- **UI suite:**
  - Start the server with the `hirdup-frontend-offline-demo` launch config (port 3101).
  - Booth specs need `hirdup-frontend-booth-dev`. Their first test can time out on a cold compile, so rerun with `--last-failed` before treating a failure as real.

## Review Focus

1. **Shortcuts while typing:** pressing `a`, `d` or `/` inside the interview answer box, the code editor or any field must type the letter. It must not accept or decline a request or move focus. Tested in Task 3 (`isTypingTarget`) and Task 10 (requests page).
2. **Missing data:** a candidate with no report, no score, no requests or no activity must see a written empty state, never `–`, `NaN`, `null/100` or an empty panel. Tested in Task 1 (`markTicksFilled(null)`), Task 2 (kit) and Task 9 (results with no report).
3. **Long values at phone width:** long names, role titles, skill lists and salary lines must wrap or truncate with no sideways scroll at 390px. `expectCleanScreen(page, { width: 390 })` runs in Tasks 4, 5, 9, 10, 11 and 12.
4. **First visit and theme:** with no stored theme the app opens dark, with no light flash. Printing the recruiter report from dark mode gives black text on white. Tested in Task 1 (default theme) and Task 12 (print).
5. **Backend down:** a network failure shows "Couldn't reach HirdUp. Check the backend is running, then retry." with a Retry button, never "Failed to fetch". Tested in Task 1 (`friendlyError`) and Task 8 (interview prep).

---

## Cut 1: demo path

### Task 1: Tokens, fonts, default theme and helper logic

**Files:**
- Modify: `src/app/globals.css` (`@theme`, `@theme inline`, `.dark`, print block at the end)
- Modify: `src/app/layout.tsx` (fonts, `ThemeProvider`, the hard-coded `light` class on `<html>`)
- Create: `src/lib/ui/score.ts`, `src/lib/ui/friendly-error.ts`
- Modify: `src/lib/report-display-adapter.ts` (`verdictForScore` delegates to `scoreBand`; `percentileForScore` is no longer rendered anywhere)
- Test: `e2e/unit/ui-logic.spec.ts` (new), `e2e/ui/tokens.spec.ts`, `e2e/ui/helpers.ts` (`expectCleanScreen` weak-violet value)

**Interfaces:**
- Produces:
  - `markTicksFilled(score: number | null | undefined): number`, in `src/lib/ui/score.ts`. Returns 0–10: `round(score/10)` clamped; `null`/`undefined`/`NaN` gives 0.
  - `type BandName = "Insufficient" | "Needs Work" | "Adequate" | "Strong" | "Excellent"`.
  - `scoreBand(score: number): { name: BandName; floor: number; next: number | null }`. Thresholds: <45, 45–64, 65–79, 80–89, ≥90.
  - `friendlyError(error: unknown): string`, in `src/lib/ui/friendly-error.ts`.
  - New CSS tokens: `--color-surface`, `--color-text-faint`, `--color-error`.

- [ ] **Step 1: Write the failing unit tests** in `e2e/unit/ui-logic.spec.ts`.

```ts
import { expect, test } from "@playwright/test";
import { markTicksFilled, scoreBand } from "../../src/lib/ui/score";
import { friendlyError } from "../../src/lib/ui/friendly-error";

test("ticks follow the /100 score", () => {
  expect(markTicksFilled(79)).toBe(8);
  expect(markTicksFilled(65)).toBe(7);
  expect(markTicksFilled(0)).toBe(0);
  expect(markTicksFilled(100)).toBe(10);
  expect(markTicksFilled(140)).toBe(10);
  expect(markTicksFilled(null)).toBe(0);
  expect(markTicksFilled(Number.NaN)).toBe(0);
});

test("bands match the app thresholds", () => {
  expect(scoreBand(44).name).toBe("Insufficient");
  expect(scoreBand(45).name).toBe("Needs Work");
  expect(scoreBand(65).name).toBe("Adequate");
  expect(scoreBand(82)).toEqual({ name: "Strong", floor: 80, next: 90 });
  expect(scoreBand(90)).toEqual({ name: "Excellent", floor: 90, next: null });
});

test("network failures read plainly", () => {
  expect(friendlyError(new TypeError("Failed to fetch"))).toBe(
    "Couldn't reach HirdUp. Check the backend is running, then retry."
  );
  expect(friendlyError(new Error("Session expired. Sign in again."))).toBe("Session expired. Sign in again.");
  expect(friendlyError(undefined)).toBe("Something went wrong. Try again.");
});
```

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npx playwright test e2e/unit/ui-logic.spec.ts`. Expected: FAIL, cannot resolve `src/lib/ui/score`.

- [ ] **Step 3: Implement `score.ts` and `friendly-error.ts`.**
  - `friendlyError` maps `TypeError` messages matching `/failed to fetch|networkerror|load failed/i` to the network sentence above.
  - It returns any other `Error`'s message unchanged, unless that message is empty or matches the same pattern.
  - Make `verdictForScore` in `report-display-adapter.ts` return `scoreBand(score).name`.

- [ ] **Step 4: Run the unit tests and confirm they pass.** Run `npx playwright test e2e/unit/ui-logic.spec.ts`. Expected: 3 passed.

- [ ] **Step 5: Rewrite `e2e/ui/tokens.spec.ts`** to the new values. Keep the weight test and the mono probe.
  - **"mona sans is the interface font":** body `fontFamily` contains `Mona Sans`; the `font-mono` probe contains `IBM Plex Mono`.
  - **"dark is the default":** no `setTheme`. `html` has class `dark`; body background `rgb(16, 16, 19)`; colour `rgb(237, 237, 240)`.
  - **"light palette":** `setTheme(page, "light")`; background `rgb(253, 253, 253)`; colour `rgb(27, 27, 32)`.
  - **"dark accent ink":** `--color-accent-ink` is `#9789F2`.
  - In `helpers.ts`, change the weak-violet probe from `rgb(117, 89, 240)` to `rgb(111, 96, 224)`, the new dark `--color-accent`.

- [ ] **Step 6: Run the token tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts tokens`. Expected: FAIL on font and palette.

- [ ] **Step 7: Remap the tokens in `globals.css`.**
  - Put the **light** values in `@theme` and the **dark** values in `.dark`, exactly as in the spec's colour table. The one exception is light `--color-text-muted: #6B6C74`.
  - Add `--color-surface`, `--color-text-faint` and `--color-error`. Point `--color-card` at `--color-surface` and keep `--color-bg-dark` (`#0C0C0F`).
  - **Radii:** `--radius-control: 6px`, `--radius-card: 8px`, `--radius-tile: 12px`; `--radius-sm` 4px, `--radius-md` 6px, `--radius-lg` 8px, `--radius-xl` 12px.
  - **Shadows:**
    - `--shadow-card: none`;
    - `--shadow-hover: none`;
    - `--shadow-float: 0 16px 40px rgba(0,0,0,.28)`;
    - `--shadow-focus: 0 0 0 3px var(--color-accent-light)`;
    - add `--shadow-raise: inset 0 1px 0 rgba(255,255,255,.7)`, with `.04` in `.dark`.
  - **Type scale:**
    - `--text-hero: 52px`, line height 1.04, tracking -0.035em;
    - `--text-headline: 32px`, 1.15, -0.025em;
    - `--text-large-title: 20px`, 1.3, -0.015em;
    - `--text-title: 15px`, 1.4;
    - `--text-body: 14px`, 1.45;
    - `--text-body-lg: 17px`, 1.5;
    - `--text-label: 13px`;
    - `--text-overline: 12px`;
    - set `--text-tile` and `--text-intro` to 20px and 17px.
  - `--spacing-section-y: 96px`.
  - Map `--font-sans: var(--font-mona), system-ui, sans-serif`.
  - Remove the `.glass` component class; Task 4 removes its users.
  - In the print block, replace the `.md\:ml-\[248px\]` and `.pt-16` rules with `.app-content { margin-left: 0 !important }` and `#app-main { padding-top: 0 !important; overflow: visible !important; height: auto !important }`. Add:

```css
@media print {
  html, html.dark { color-scheme: light; }
  html.dark body, html.dark #app-main { --color-bg-primary: #fff; --color-surface: #fff; --color-text-primary: #111; --color-text-secondary: #333; --color-text-muted: #444; --color-border: #ccc; --color-border-subtle: #ddd; color: #111; }
}
```

- [ ] **Step 8: Update `layout.tsx`.**
  - Load `Mona_Sans({ subsets: ["latin"], variable: "--font-mona", display: "swap" })` in place of Inter.
  - Remove the literal `light` from the `<html>` className.
  - Set `ThemeProvider` to `defaultTheme="dark"` and `enableSystem={false}`.
  - Add `tabular-nums` to the body class.

- [ ] **Step 9: Run the checks and confirm they pass.**
  - Run `npx playwright test -c playwright.ui.config.ts tokens`. Expected: all pass.
  - Run `npx tsc --noEmit`. Expected: no output.

- [ ] **Step 10: Commit.**

```bash
git add src/app/globals.css src/app/layout.tsx src/lib/ui src/lib/report-display-adapter.ts e2e/unit/ui-logic.spec.ts e2e/ui/tokens.spec.ts e2e/ui/helpers.ts
git commit -m "feat(ui): Linear-style tokens, Mona Sans, dark default, score and error helpers"
```

### Task 2: Shared kit components

**Files:**
- Modify: `src/components/ui/button.tsx`, `field.tsx`, `segmented-control.tsx`, `theme-toggle.tsx`
- Create, all in `src/components/ui/`: `kbd.tsx`, `status-glyph.tsx`, `mark-ticks.tsx`, `score-band.tsx`, `chip.tsx`, `panel.tsx`, `property-list.tsx`, `activity-timeline.tsx`, `list.tsx`, `states.tsx`, `page-header.tsx`
- Modify: `src/app/dev/kit/kit-showcase.tsx`. Show every component below in both themes, and stop showing glass-bar, reveal, score rings and animated counter.
- Modify: `src/components/dashboard/marketplace-status-badge.tsx`. Render `StatusLabel` and keep its props and exported name.
- Modify: `src/components/dashboard/sample-badge.tsx`. A neutral `Chip` reading "Sample".
- Test: `e2e/ui/kit.spec.ts`

**Interfaces:**
- Consumes: `markTicksFilled` and `scoreBand` (Task 1).
- Produces (all exported from their files; class names on `className` merge via `cn`):
  - **Button:** `Button` props unchanged, plus `variant: "primary" | "secondary" | "ghost" | "danger" | "plain"` and `kbd?: string`.
    - Sizes: `sm` is `h-[26px] px-2.5 text-[12.5px]`, `md` is `h-[30px] px-3 text-[13px]`, `lg` is `h-[38px] px-4 text-[14px]`.
    - `rounded-[6px]`. Keep `data-ui="button"` and `data-variant`.
  - `Kbd({ children, onAccent?: boolean })`.
  - `type GlyphStatus = "published" | "draft" | "pending" | "declined" | "error"`.
  - `StatusGlyph({ status, label?: string, className? })`: a 14px svg with `role="img"` and `aria-label={label ?? default}`.
  - `StatusLabel({ status, children })`: glyph plus label text in `--color-text-secondary`.
  - `MarkTicks({ score: number | null, className? })`: 10 bars of 9×5px with a 3px gap. Accessible name `"{score} out of 100"`, or `"Not marked"` when the score is null.
  - `ScoreBand({ score: number })`: shows the band name and the range of the band it sits in. Wrapper has `data-allow-gradient`.
  - `Chip({ children, dot?: boolean })`: neutral only.
  - `Panel({ title?: ReactNode, meta?: ReactNode, actions?: ReactNode, as?: "section" | "div" | "article", className?, children })`.
  - `PropertyList({ items: { label: string; value: ReactNode }[] })`: a `<dl>` with a 92px label column.
  - `ActivityTimeline({ items: { id: string; title: ReactNode; time: string; accent?: boolean }[] })`.
  - `ListGroup({ status?: GlyphStatus, label: string, count?: number, children })`.
  - `ListRow({ selected?: boolean, href?: string, onSelect?: () => void, actions?: ReactNode, className?, children })`.
    - `actions` are visible on hover, `:focus-within` and `data-selected`, and always on `(hover: none)`.
  - `EmptyState({ title: string, action?: ReactNode })`.
  - `ErrorState({ message: string, onRetry?: () => void })`: shows a `Retry` secondary button.
  - `SkeletonRows({ rows?: number })`.
  - `PageHeader({ crumbs: { label: string; href?: string }[], idLabel?: string, sample?: boolean, actions?: ReactNode })`.
    - 46px tall. The last crumb renders as the page `<h1>` at 15px/600; `idLabel` is in mono.

- [ ] **Step 1: Write failing kit tests** in `e2e/ui/kit.spec.ts`. Keep the field and segmented tests; delete the glass-bar test.

```ts
test("buttons are 6px with press feedback", async ({ page }) => {
  await setTheme(page, "light");
  await page.goto("/dev/kit");
  const primary = page.locator('[data-ui="button"][data-variant="primary"]').first();
  const s = await primary.evaluate((el) => { const c = getComputedStyle(el); return { r: parseFloat(c.borderTopLeftRadius), h: el.getBoundingClientRect().height, t: c.transitionProperty, bg: c.backgroundColor }; });
  expect(s.r).toBe(6);
  expect(s.h).toBe(30);
  expect(s.t).toContain("transform");
  expect(s.bg).toBe("rgb(102, 86, 208)");
});

test("selected segment is readable in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await page.goto("/dev/kit");
    const on = page.getByRole("button", { name: "Pending (3)" });
    const [fg, bg] = await on.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    expect(fg).not.toBe(bg);
    expect(await contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  }
});

test("mark ticks and status glyphs are named", async ({ page }) => {
  await expect(page.getByRole("img", { name: "79 out of 100" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Not marked" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Published" }).first()).toBeVisible();
});

test("states", async ({ page }) => {
  await expect(page.getByText("No requests yet. Publish your profile so recruiters can find you.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
});

test("kit is clean in both themes", async ({ page }) => {
  for (const theme of ["light", "dark"] as const) {
    await setTheme(page, theme);
    await page.goto("/dev/kit");
    await expectCleanScreen(page);
    await expectCleanScreen(page, { width: 390 });
  }
});
```

  - Add `contrast(fg: string, bg: string): number` to `e2e/ui/helpers.ts`. It parses `rgb()` strings and applies the WCAG relative-luminance formula; Task 4 reuses it.
  - The kit showcase must render MarkTicks for 79 and for null, at least one StatusGlyph for each status, an `EmptyState` with exactly that title, and an `ErrorState`.

- [ ] **Step 2: Run the kit tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts kit`. Expected: FAIL.

- [ ] **Step 3: Build and restyle the components** to the Interfaces above and the spec's Shared kit section.
  - **Button:** primary is `bg-[var(--color-accent)] text-white`. Secondary is a surface fill with a border and `--shadow-raise`. Ghost is text only with a subtle hover. Danger uses `--color-error`. Plain keeps its link-with-chevron style in `--color-accent-ink`.
  - **Field:** controls 30px tall (add `size?: "md" | "lg"`, where lg is 38px for auth), 6px radius, `bg-[var(--color-surface)]`. Focus is an accent border plus a `--shadow-focus` halo. The error border and text use `--color-error`.
  - **SegmentedControl:** a 6px-radius track in `--color-bg-subtle`. The active segment is `--color-surface` with primary text and the raise shadow, and the `dark:bg-[#2C2C2E]` literal is removed.

- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts kit a11y`. Expected: all pass.

- [ ] **Step 5: Commit.**

```bash
git add src/components/ui src/components/dashboard/marketplace-status-badge.tsx src/components/dashboard/sample-badge.tsx src/app/dev/kit e2e/ui/kit.spec.ts e2e/ui/helpers.ts
git commit -m "feat(ui): Linear-style kit (buttons, fields, glyphs, ticks, panels, lists, states)"
```

### Task 3: Keyboard shortcuts

**Files:**
- Create: `src/lib/ui/shortcuts.ts`, `src/components/ui/use-shortcut.ts`
- Test: `e2e/unit/ui-logic.spec.ts` (add a test), `e2e/ui/kit.spec.ts` (add a test)

**Interfaces:**
- Produces:
  - `isTypingTarget(target: EventTarget | null): boolean`. True for `input`, `textarea`, `select`, any `[contenteditable]`, and anything inside `.monaco-editor`, `.cm-editor` or `[data-code-editor]`.
  - `useShortcut(key: string, handler: (event: KeyboardEvent) => void, options?: { mod?: boolean; enabled?: boolean })`.
    - `mod` means Ctrl on Windows and Linux, Meta on Mac.
    - It ignores events where `isTypingTarget(event.target)`, unless `mod` is set.
    - It calls `preventDefault` when it handles the key.

- [ ] **Step 1: Add a failing unit test** in `ui-logic.spec.ts` for `isTypingTarget`.
  - Build a fake target object with `tagName: "TEXTAREA"`, `isContentEditable: false` and `closest: () => null`. Expect true.
  - `tagName: "DIV"` with `isContentEditable: true`: true.
  - `tagName: "DIV"` whose `closest(".monaco-editor, .cm-editor, [data-code-editor]")` returns an object: true.
  - `tagName: "BUTTON"`: false. `null`: false.

- [ ] **Step 2: Run the test and confirm it fails.** Run `npx playwright test e2e/unit/ui-logic.spec.ts`. Expected: FAIL.

- [ ] **Step 3: Implement both files.** In the kit page, wire `useShortcut("/", focus kit search)` and show `<Kbd>/</Kbd>` beside that input.

- [ ] **Step 4: Add the kit browser test "slash focuses search but types in fields".**
  - Press `/` on the page body and expect the kit search input to be focused.
  - Then focus the kit's email field and type `/a`. Expect its value to end with `/a` and the search input not to be focused.

- [ ] **Step 5: Run the checks and confirm they pass.** Run `npx playwright test e2e/unit/ui-logic.spec.ts` and `npx playwright test -c playwright.ui.config.ts kit`. Expected: all pass.

- [ ] **Step 6: Commit.**

```bash
git add src/lib/ui/shortcuts.ts src/components/ui/use-shortcut.ts src/app/dev/kit e2e/unit/ui-logic.spec.ts e2e/ui/kit.spec.ts
git commit -m "feat(ui): keyboard shortcut hook that never fires while typing"
```

### Task 4: AppShell for student, recruiter and admin

**Files:**
- Create: `src/components/shell/app-shell.tsx`
- Modify:
  - `src/app/dashboard/student/layout.tsx`, `src/app/dashboard/company/layout.tsx`, `src/app/dashboard/admin/layout.tsx`. Each keeps its own data loading, `AuthGuard`, booth handling and `NAV`; the markup moves into `AppShell`.
  - `src/components/dashboard/mobile-dashboard-nav.tsx`, `notification-bell.tsx`, `breadcrumbs.tsx` (restyle; `Breadcrumbs` becomes a thin wrapper over `PageHeader` crumbs or is deleted if unused)
  - `src/components/brand-logo.tsx`, only if the bars clash.
- Delete: `src/components/ui/glass-bar.tsx`
- Test: `e2e/ui/shell.spec.ts`

**Interfaces:**
- Consumes: `Kbd`, `useShortcut` (Tasks 2–3), `DashboardNavItem` from `mobile-dashboard-nav.tsx`.
- Produces: `AppShell` with these props:

```ts
type AppShellProps = {
  portalLabel: string;
  homeHref: string;
  nav: DashboardNavItem[];
  sections?: { title: string; items: DashboardNavItem[] }[];
  counts?: Partial<Record<string, number>>;
  isActive: (pathname: string, href: string) => boolean;
  account: { name: string; href: string; caption: string };
  search?: { placeholder: string; ariaLabel: string; onSubmit: (query: string) => void };
  onSignOut: () => void;
  footerExtra?: ReactNode;
  children: ReactNode;
};
```

  - `counts` is keyed by nav label.
  - `search` is omitted for admin.
  - `footerExtra` is used for `NextVisitorButton`.

- **Markup contract:**
  - `aside`, 208px, `bg-[var(--color-bg-secondary)]`, border-right `--color-border-subtle`. Content goes in `div.app-content md:ml-[208px]`.
  - A solid `header` 48px high with a bottom border, holding the mobile nav, the theme toggle and the notification bell.
  - `main#app-main` with `pt-12`. Keep the skip link.
  - Active nav item: `--color-bg-subtle` background, primary text, icon `--color-accent-ink`. Inactive icons use `--color-text-muted`.
  - The search field sits in the sidebar under the logo, with a `Ctrl K` hint. The hint reads `⌘K` when `navigator.platform` starts with `Mac`. `useShortcut("k", focus, { mod: true })`.
- **Per role:**
  - Student keeps its current search submit, which goes to activity.
  - Recruiter: `onSubmit` runs `router.push("/dashboard/company/search?query=" + encodeURIComponent(q))`, and the search page reads `query` on load (see Task 11).
  - Admin: no `search` prop.
- The focused-assessment branch of the student layout stays outside `AppShell`, unchanged.

- [ ] **Step 1: Rewrite `e2e/ui/shell.spec.ts` to the new values.**
  - Width 208.
  - Sidebar background `rgb(12, 12, 15)` in the default dark theme.
  - The active link's background `rgb(28, 28, 33)`, and its text passes `contrast(...) >= 4.5`.
  - Replace "glass header" with "solid header": `backdropFilter` is `none` and `borderBottomWidth` is `1px`.
  - Add "ctrl k focuses search": `page.keyboard.press("Control+k")`, then expect `aside input[type=search]` to be focused.
  - Add "clean in both themes at 390 and 1280" using `expectCleanScreen`.
  - Keep "sign out" and "mobile nav" as they are.

- [ ] **Step 2: Run the shell tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts shell`. Expected: FAIL on width, colour and header.

- [ ] **Step 3: Build `AppShell` and move all three layouts onto it.** Delete `glass-bar.tsx` and its imports, including `landing-nav.tsx`, which becomes a solid nav with a bottom border.

- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts shell admin homes a11y`, then `npx tsc --noEmit` and `npx eslint src`. Expected: all pass and no output.

- [ ] **Step 5: Commit.**

```bash
git add -A src/components/shell src/app/dashboard/*/layout.tsx src/components/dashboard src/components/ui src/components/landing/landing-nav.tsx src/components/brand-logo.tsx e2e/ui/shell.spec.ts
git commit -m "feat(shell): one Linear-style AppShell for student, recruiter and admin"
```

### Task 5: Landing page

**Files:**
- Modify: `src/app/page.tsx`, `src/components/landing/hero.tsx`, `report-preview.tsx`, `rankings.tsx`, `landing-footer.tsx`, `landing-nav.tsx`
- Create: `src/components/landing/product-picture.tsx` (the recruiter list in code, with sample data), `src/components/landing/facts.tsx`, `src/components/landing/how-scored.tsx`
- Delete: `src/components/landing/feature-tiles.tsx`, `evidence-story.tsx`, `score-moment.tsx`, `src/components/ui/reveal.tsx`, `src/components/ui/section.tsx`, if nothing else imports them
- Test: `e2e/ui/landing.spec.ts`, `e2e/ui/smoke.spec.ts`

**Interfaces:**
- Consumes: `Button`, `ListRow`, `StatusGlyph`, `MarkTicks`, `Chip` (Task 2).
- Copy (exact):
  - h1: "Technical interviews, marked and searchable." The muted continuation sits in a `<span>` inside the h1: "Students prove skill once. Recruiters find them by what they can do."
  - The paragraph and facts must not say marks are out of 10. Use: "Every answer gets a mark and the reason for it."
  - Nav links: How it works (`#how-it-works`), For recruiters, Rankings (`#rankings`); Log in, Sign up (primary).
  - CTAs keep `Start as Student` (primary lg) and `Hiring? Start as a recruiter` (secondary lg).
- Sections, in order:
  1. Hero and product picture.
  2. `section#features`: the three facts.
  3. `section#how-it-works`: four steps, next to `ReportPreview` with the heading `Assessment report` and the `Example data` marker.
  4. `section#rankings`.
  5. A closing line with the two CTAs.
  6. Footer.
- The `candidate demo` and `recruiter demo` links stay. The hero entrance wrapper keeps `data-reveal`.
- The product picture's bottom fade wrapper carries `data-allow-gradient`. On phones the picture shows three rows and no table columns.

- [ ] **Step 1: Update the tests.**
  - In `landing.spec.ts`, change the hero h1 assertion to `toContainText("Technical interviews, marked and searchable.")`.
  - Change the section-order test to expect `features`, `how-it-works`, `rankings` in that order.
  - In `smoke.spec.ts`, change `Stop applying.` to `Technical interviews`.
  - Everything else in both files stays.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts landing smoke`. Expected: FAIL on the headline and order.

- [ ] **Step 3: Rebuild the landing page** per the spec's Landing section. Motion: one CSS entrance for headline, text, buttons, then the picture, under 500ms total. No scroll-linked motion.

- [ ] **Step 4: Run the checks and confirm they pass.**
  - Run `npx playwright test -c playwright.ui.config.ts landing smoke a11y`. Expected: all pass, including "clean at both widths", "dark mode", "reduced motion" and "readable without javascript".
  - Run `rg -n "Stop applying|DNA|journey|unlock|—" src/app/page.tsx src/components/landing`. Expected: no matches.

- [ ] **Step 5: Commit.**

```bash
git add -A src/app/page.tsx src/components/landing src/components/ui e2e/ui/landing.spec.ts e2e/ui/smoke.spec.ts
git commit -m "feat(landing): calm Linear-style landing with the real product list"
```

### Task 6: Login and signup

**Files:**
- Modify: `src/app/login/page.tsx`, `src/app/signup/page.tsx`
- Test: `e2e/ui/auth.spec.ts`. Read only, plus one added test.

**Interfaces:**
- Consumes: `Field` (`size="lg"`), `Button` (`size="lg"`), `SegmentedControl`, `ErrorState`, `friendlyError`.
- Layout: a single centred column, max 380px, on `--color-bg-primary`. The logo, a page title at 20px/600, the role `SegmentedControl` (keep its option labels), the Fields, a primary lg submit, and the demo buttons as secondary lg. No side panel.
- Remove the visible "Backend unavailable. Continuing in local demo mode." notice. When the fallback is used, say nothing beyond the normal flow.
- Every `id`, label, placeholder and button name stays.

- [ ] **Step 1: Add the test "role switch is readable"** to `auth.spec.ts`. On `/login`, in both themes, the selected role button's text-to-background contrast is at least 4.5 (helper `contrast`). Then run `npx playwright test -c playwright.ui.config.ts auth`. Expected: the new test FAILS, because today the selected role is dark text on a dark pill.
- [ ] **Step 2: Restyle both pages** to the layout above.
- [ ] **Step 3: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts auth smoke a11y`. Expected: all pass. Check by eye at 390px and 1280px in both themes.
- [ ] **Step 4: Commit.**

```bash
git add src/app/login/page.tsx src/app/signup/page.tsx e2e/ui/auth.spec.ts
git commit -m "feat(auth): plain single-column login and signup with a readable role switch"
```

### Task 7: Onboarding

**Files:**
- Modify: `src/app/onboarding/page.tsx`. Change classes and markup only; the step logic, resume parsing and API calls stay as they are.
- Test: `e2e/ui/onboarding.spec.ts`, `e2e/ui/booth.spec.ts`. Both are read only.

**Interfaces:**
- Consumes: `Field`, `Button`, `Panel`, `Chip`, `SegmentedControl`, `ErrorState`, `friendlyError`.
- Header: "Step N of M" in muted text plus a 2px violet progress line.
- The resume-upload and manual-entry choice: two selectable rows with a radio look (`role="radio"` inside `role="radiogroup"`, keeping the current button names such as `Enter Details Manually`). No big icons.
- Skills are neutral `Chip`s.
- The assistant panel: a plain `Panel` on the right (stacked on mobile), with no sparkle icons, gradients or glow.
- Fix the faded, half-loaded tiles: no entrance opacity animation on these tiles.

- [ ] **Step 1: Restyle the page** as described above.
- [ ] **Step 2: Run the checks and confirm they pass.**
  - Run `npx playwright test -c playwright.ui.config.ts onboarding a11y`. Expected: all pass.
  - Run `npx playwright test -c playwright.ui.config.ts booth --grep onboarding` on the booth-dev server. Expected: pass.
  - Add `await expectCleanScreen(page, { width: 390 })` to the first onboarding test; it must pass.
- [ ] **Step 3: Commit.**

```bash
git add src/app/onboarding/page.tsx e2e/ui/onboarding.spec.ts
git commit -m "feat(onboarding): calm stepped flow on the new kit"
```

### Task 8: Interview prep and interview

**Files:**
- Modify:
  - `src/app/dashboard/student/interview/prep/page.tsx`
  - `src/app/dashboard/student/interview/page.tsx` (classes and markup only, no state or flow change)
  - `src/components/interview/camera-consent.tsx`, `camera-self-view.tsx`
  - `src/components/dashboard/integrity-flags.tsx`, `offline-grading-marker.tsx`
- Test: `e2e/ui/interview.spec.ts`, `code-runner.spec.ts`, `coding-split.spec.ts`, `integrity.spec.ts`. All read only, except one added test.

**Interfaces:**
- Consumes: `PageHeader`, `Panel`, `Button`, `ErrorState`, `SkeletonRows`, `friendlyError`, `Chip`.
- **Prep:** `PageHeader` crumbs `[{ label: "Assessment" }]`. One `Panel` holds the blueprint as a `PropertyList` (role, level, number and kinds of questions, rules). One primary `Start Assessment` / `Continue Assessment`.
  - Load errors render `ErrorState` with `friendlyError(err)` and Retry, replacing both raw "Failed to fetch" lines.
- **Interview:**
  - The question is 15px/600; the meta "Question 3 of 8" is muted, with a 2px violet progress line.
  - The code editor sits in a `Panel` with its wrapper marked `data-code-editor`, so shortcuts never fire there.
  - `Submit Answer` is primary.
  - The analysing state is one centred muted line plus `SkeletonRows`. The only motion is an opacity crossfade between questions of at most 150ms.

- [ ] **Step 1: Add the test "prep shows a plain error when the API is down"** to `interview.spec.ts`.
  - Use `page.route("**/api/v1/**", (r) => r.abort("failed"))` on the prep page, after `demoLogin`.
  - Expect the text "Couldn't reach HirdUp. Check the backend is running, then retry." and a `Retry` button.
  - Expect `getByText("Failed to fetch")` to have count 0.
- [ ] **Step 2: Run the new test and confirm it fails.** Run `npx playwright test -c playwright.ui.config.ts interview --grep "API is down"`. Expected: FAIL.
- [ ] **Step 3: Restyle prep, the interview and the camera and integrity components** as described above.
- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts interview code-runner coding-split integrity integrity-report`. Expected: all pass. The `AI part 65/100` strings are unchanged.
- [ ] **Step 5: Commit.**

```bash
git add src/app/dashboard/student/interview src/components/interview src/components/dashboard/integrity-flags.tsx src/components/dashboard/offline-grading-marker.tsx e2e/ui/interview.spec.ts
git commit -m "feat(interview): focused Linear-style prep and interview with plain errors"
```

### Task 9: Results and the student dashboard

**Files:**
- Modify:
  - `src/app/dashboard/student/results/page.tsx`
  - `src/app/dashboard/student/page.tsx`
  - `src/components/dashboard/journey-checklist.tsx`, `assessment-evidence.tsx`, `transcript-view.tsx`
- Delete: `src/components/ui/animated-counter.tsx`, `animated-score-ring.tsx`, `score-ring.tsx`, `page-transition.tsx`. `page-title.tsx` is deleted in Task 11, after its last users move.
- Test: `e2e/ui/results.spec.ts`, `homes.spec.ts`, `rehearsal-fixes.spec.ts`, `review-fixes.spec.ts`. All read only, plus added tests.

**Interfaces:**
- Consumes: `PageHeader`, `ScoreBand`, `MarkTicks`, `ListRow`, `Chip`, `PropertyList`, `ActivityTimeline`, `Panel`, `StatusLabel`, `EmptyState`, `ErrorState`, `useShortcut`, `scoreBand`.
- **Results layout:**
  - **Main column:**
    - **Score block:** a 64px score figure with `/100`, then a meaning line that keeps the existing "You scored" text, then the band name and `ScoreBand`.
    - **Answers list:** one row per question with the `Q1` mono number, title, `Chip` for type (Written, Code or Chat, grey), `MarkTicks`, `NN/100` and a one-line reason.
  - **Right panel (244px):**
    - `PropertyList`: visibility, marketplace, role and level;
    - the pending-request card with `Accept` / `Decline` (A/D hints only if wired with `useShortcut` on this page);
    - `ActivityTimeline`.
  - `PageHeader` holds the actions, including `Publish Profile`. Keep `Verified Insights` and every protected string.
- Remove all "Backend unavailable…" and "Demo fallback…" messages from this page. Do not render `percentileForScore`.
- With no report, show `EmptyState` with the title "No results yet. Finish the assessment to get your marks." and action `Start Assessment`.
- **Student dashboard:**
  - Replace the four stat cards with a "Next step" `Panel` (one sentence and one primary action).
  - On the right, a `PropertyList`: score or "Not assessed yet", visibility glyph, pending requests.
  - The journey checklist becomes `ListRow`s with glyphs; recent activity uses `ActivityTimeline`.
  - Remove the developer messages at lines 137 and 222.

- [ ] **Step 1: Add tests to `results.spec.ts`.**
  - **"no developer notes":** on the demo results page, `getByText(/Backend unavailable|Demo fallback/)` has count 0.
  - **"marks show ticks and /100":** the first answer row has an `img` named `/out of 100$/` and text matching `/\d+\/100/`.
  - **"no report shows the empty state":** with `page.route` returning 404 for the report endpoint and demo fallback storage cleared, expect the empty-state title.
  - Add `expectCleanScreen(page, { width: 390 })` in both themes.
- [ ] **Step 2: Run the new tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts results`. Expected: the new tests FAIL.
- [ ] **Step 3: Rebuild results and the dashboard** to the layout above. Delete the retired components.
- [ ] **Step 4: Run the checks and confirm they pass.**
  - Run `npx playwright test -c playwright.ui.config.ts results homes rehearsal-fixes review-fixes a11y`. Expected: all pass.
  - Run `rg -n "animated-counter|score-ring|page-transition" src`. Expected: no matches.
- [ ] **Step 5: Commit.**

```bash
git add -A src/app/dashboard/student/results/page.tsx src/app/dashboard/student/page.tsx src/components e2e/ui/results.spec.ts
git commit -m "feat(results): Linear-style results and dashboard; retire rings and counters"
```

### Task 10: Visibility and student requests

**Files:**
- Modify: `src/app/dashboard/student/visibility/page.tsx`, `src/app/dashboard/student/requests/page.tsx`, `src/components/dashboard/anonymity-toggle.tsx`
- Test: `e2e/ui/marketplace.spec.ts`, `anonymity.spec.ts`. Read only, plus added tests.

**Interfaces:**
- Consumes: `PageHeader`, `PropertyList`, `ListGroup`, `ListRow`, `StatusLabel`, `Button`, `Kbd`, `useShortcut`, `EmptyState`, `CandidateSummaryCard` (restyled in Task 11; until then, use as is).
- **Visibility:**
  - A `PropertyList` of what recruiters see.
  - The anonymity switch (keep `role="switch"`) and `Publish Profile`.
  - A preview of the candidate row exactly as recruiters see it.
  - Remove the "Demo fallback mode" texts at lines 172, 228 and 315. Where 315 showed `–`, show "No report yet".
- **Requests:**
  - `ListGroup`s: Pending, Accepted, Declined, each with a count. A row shows the role, salary line, mode and `Accept` / `Decline`.
  - A row is selectable by click or arrow keys; the selected row has `data-selected`.
  - `A` and `D` act on the selected pending row through `useShortcut`; the buttons show `Kbd` hints.
  - Keep `Accepted (n)` / `Pending (n)` names, `Loading requests...` and `Confirm interview`.
  - When there are no requests: `EmptyState` with "No requests yet. Publish your profile so recruiters can find you."

- [ ] **Step 1: Add tests to `e2e/ui/marketplace.spec.ts`.**
  - **"A accepts the selected request":** demo student, requests page, click the first pending row, press `a`, expect it under the Accepted group.
  - **"typing a does not accept":** focus the page's `Optional comment` field (or any text input there) and type `a`. Expect no row to change group.
  - Add `expectCleanScreen(page, { width: 390 })`.
- [ ] **Step 2: Run the new tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts marketplace`. Expected: the new tests FAIL.
- [ ] **Step 3: Restyle both pages and wire the shortcuts.**
- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts marketplace anonymity booth --grep "visibility|publish"` on the booth-dev server, then `marketplace` on the offline server. Expected: all pass.
- [ ] **Step 5: Commit.**

```bash
git add src/app/dashboard/student/visibility src/app/dashboard/student/requests src/components/dashboard/anonymity-toggle.tsx e2e/ui/marketplace.spec.ts
git commit -m "feat(student): visibility and requests as Linear lists with A/D shortcuts"
```

### Task 11: Recruiter dashboard and search

**Files:**
- Modify: `src/app/dashboard/company/page.tsx`, `src/app/dashboard/company/search/page.tsx`, `src/components/dashboard/candidate-summary-card.tsx`, `marketplace-empty-state.tsx`
- Delete: `src/components/ui/page-title.tsx`. Tasks 9–11 moved its users to `PageHeader`; `rg -n "page-title" src` must return nothing first.
- Test: `e2e/marketplace.spec.ts` (backend e2e, read only), `e2e/ui/marketplace.spec.ts` (added tests)

**Interfaces:**
- Consumes: `PageHeader`, `ListGroup`, `ListRow`, `StatusGlyph`, `MarkTicks`, `Chip`, `Kbd`, `useShortcut`, `EmptyState`.
- Produces: `CandidateSummaryCard` keeps its props and export name, and renders as a `ListRow`.
  - The row grid is the mockup's `.crow`: `16px 62px minmax(150px,1.4fr) 1fr 80px 24px 150px`. Its cells are glyph, mono ID, role and level, neutral skill chips, `MarkTicks` with the score, and actions.
  - The `Invite to Interview` button sits in the row's `actions` and stays `whitespace-nowrap`.
- **Search:**
  - `PageHeader` with crumbs "Find verified talent". The heading text stays `Find verified talent`.
  - The input keeps its placeholder `e.g. AI ML FastAPI RAG`, has a `Kbd` `/` hint, and is wired with `useShortcut("/")`.
  - The `Search` button and filter chips.
  - Results are grouped by status with `ListGroup`.
  - Keep the `Semantic vector match (BERT embeddings + pgvector)` text where it appears.
  - On load, read `?query=` from `useSearchParams` and run the search, so the sidebar search from Task 4 lands on results.
- **Dashboard:** `Recommended verified talent` as `ListRow`s, a sent-requests summary as a short list, and a `PropertyList` summary. No stat-card row.

- [ ] **Step 1: Add tests to `e2e/ui/marketplace.spec.ts`.**
  - **"sidebar search opens recruiter search with the query":** demo recruiter, type `FastAPI` in `aside input[type=search]` and press Enter. Expect the URL to contain `/dashboard/company/search?query=FastAPI` and the search input value to be `FastAPI`.
  - **"slash focuses recruiter search".**
  - Add `expectCleanScreen(page, { width: 390 })`.
- [ ] **Step 2: Run the new tests and confirm they fail.** Run `npx playwright test -c playwright.ui.config.ts marketplace --grep "recruiter search"`. Expected: FAIL.
- [ ] **Step 3: Rebuild the dashboard, search and `CandidateSummaryCard`.**
- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts marketplace homes a11y`. Expected: all pass.
- [ ] **Step 5: Commit.**

```bash
git add -A src/components/ui src/app/dashboard/company/page.tsx src/app/dashboard/company/search src/components/dashboard/candidate-summary-card.tsx src/components/dashboard/marketplace-empty-state.tsx e2e/ui/marketplace.spec.ts
git commit -m "feat(recruiter): grouped Linear list search and recruiter dashboard"
```

### Task 12: Candidate profile, invite composer and printed report

**Files:**
- Modify: `src/app/dashboard/company/candidate/page.tsx`, `src/app/dashboard/company/candidate/report/page.tsx`, `src/components/dashboard/invite-composer.tsx`
- Test: `e2e/ui/integrity-report.spec.ts` (read only), `e2e/ui/marketplace.spec.ts` (added print test)

**Interfaces:**
- Consumes: `PageHeader`, `ScoreBand`, `MarkTicks`, `ListRow`, `Chip`, `PropertyList`, `ActivityTimeline`, `Panel`, `Button`, `Field`.
- **Profile:**
  - The same detail layout as results, from the recruiter's side.
  - Anonymous profiles take the candidate number as the title.
  - The `Verified Insights` section and the restyled integrity flags.
  - The right panel has a `PropertyList` and the `Invite to Interview` action. It opens `InviteComposer` in a 12px-radius dialog with `--shadow-float`.
- **InviteComposer:** keep every label, placeholder and button (`Salary from`, `Salary to`, `Currency / month`, `Role / title`, `Message to candidate`, `Interview mode`, `Interview window`, `Perks (comma separated`, `Send Interview Request`, `Invite Sent`). The validation box keeps class `bg-rose-50`, restyled through extra classes, so `div.bg-rose-50` still matches.
- **Report:** on screen it uses the tokens. In print it shows black on white, with no sidebar, and `HirdUp verified technical report` intact.

- [ ] **Step 1: Add the test "report prints black on white from dark mode"** to `e2e/ui/marketplace.spec.ts`.
  - `setTheme(page, "dark")`; open the report page for the demo candidate; `page.emulateMedia({ media: "print" })`.
  - Expect the body `backgroundColor` to be `rgb(255, 255, 255)` and `aside` to be hidden.
  - Expect the heading containing `HirdUp verified technical report` to have a colour whose `contrast(...)` against white is at least 7.
- [ ] **Step 2: Run the test** with `npx playwright test -c playwright.ui.config.ts marketplace --grep prints`. Expected: PASS or FAIL. If it passes from Task 1's print CSS alone, keep it as a guard.
- [ ] **Step 3: Restyle the profile, the composer and the report.**
- [ ] **Step 4: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts marketplace integrity-report a11y`. Expected: all pass.
- [ ] **Step 5: Commit.**

```bash
git add src/app/dashboard/company/candidate src/components/dashboard/invite-composer.tsx e2e/ui/marketplace.spec.ts
git commit -m "feat(recruiter): candidate profile, invite dialog and print-safe report"
```

### Task 13: Cut 1 checkpoint

**Files:** none new. Fixes only, for whatever this task turns up.

- [ ] **Step 1: Static checks.** Run `npx tsc --noEmit`, `npx eslint src` and `npm run build`. Expected: no errors; build succeeds.
- [ ] **Step 2: Full UI suite on the offline server.** Run `npx playwright test -c playwright.ui.config.ts --grep-invert booth`. Expected: all pass, or skipped where a backend is needed.
- [ ] **Step 3: Booth suite on the booth-dev server.** Run `npx playwright test -c playwright.ui.config.ts booth`, then `--last-failed` once. Expected: all pass.
- [ ] **Step 4: Unit tests.** Run `npx playwright test e2e/unit`. Expected: all pass.
- [ ] **Step 5: Backend e2e.** With the backend on port 8000 and the frontend on 3100, run `npx playwright test`. Expected: all pass.
- [ ] **Step 6: Walk the demo path** in the offline demo, in dark and then light, at 1280px and 390px. Screenshot each screen into `design-preview/linear-cut1/`, which is not committed:
  1. landing;
  2. signup;
  3. onboarding;
  4. interview;
  5. results;
  6. publish;
  7. recruiter search;
  8. candidate profile;
  9. invite;
  10. student accepts with `A`.

  At each screen, check the contrast of the selected and active states.
- [ ] **Step 7: Copy sweep.** Run `rg -n "—|Backend unavailable|Demo fallback|Failed to fetch|unlock|journey|DNA|seamless|elevate|supercharge|empower|cutting-edge|next-level|!\"" src/app src/components`. Expected: no user-facing matches; developer comments and variable names are fine.
- [ ] **Step 8: Commit any fixes.** Use `git commit -m "fix(ui): cut 1 checkpoint fixes"`, then tell the owner cut 1 is ready to demo.

---

## Cut 2: remaining screens

### Task 14: Remaining student screens

**Files:**
- Modify: `src/app/dashboard/student/activity/page.tsx`, `projects/page.tsx`, `settings/page.tsx`, `results/post-mortem/page.tsx`
- Test: `e2e/ui/homes.spec.ts`, `results.spec.ts`. Read only, plus one clean-screen check per page.

**Interfaces:**
- Consumes: `PageHeader`, `ActivityTimeline`, `ListRow`, `Field`, `Panel`, `MarkTicks`, `EmptyState`.
- **Activity:** a full-page `ActivityTimeline`. Remove the line-58 developer message.
- **Projects:** `ListRow`s, with the editor as a kit form.
- **Settings:** grouped form sections separated by rules, with no cards inside cards.
- **Post-mortem:** the results structure, with the per-answer "what to improve" text in the row's second line.

- [ ] **Step 1: Add one test per page** to `homes.spec.ts` that opens it as the demo student and calls `expectCleanScreen` at 390px and 1280px in both themes. Run `npx playwright test -c playwright.ui.config.ts homes`. Expected: the new tests FAIL (gradients, old radii or overflow), or PASS; either way keep them.
- [ ] **Step 2: Restyle the four pages.**
- [ ] **Step 3: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts homes results a11y`. Expected: all pass.
- [ ] **Step 4: Commit.** `git commit -m "feat(student): activity, projects, settings and post-mortem on the new kit"`

### Task 15: Remaining recruiter screens

**Files:**
- Modify: `src/app/dashboard/company/leaderboard/page.tsx`, `offers/page.tsx`, `saved/page.tsx`, `analytics/page.tsx`, `settings/page.tsx`
- Test: `e2e/ui/homes.spec.ts`, `marketplace.spec.ts`

**Interfaces:**
- Consumes: `ListGroup`, `ListRow`, `StatusLabel`, `MarkTicks`, `PropertyList`, `EmptyState`, `Field`.
- **Leaderboard:** a ranked list showing rank, mono ID, role and `MarkTicks` with the score.
- **Offers:** grouped by status, keeping `Accepted (n)` and its related strings.
- **Saved:** the search `ListRow` pattern.
- **Analytics:** the eight stat cards become one `PropertyList` in a `Panel`, using real numbers only. Use `EmptyState` when there is no data.
- **Settings:** like the student settings page.

- [ ] **Step 1: Add clean-screen tests for the five pages** to `homes.spec.ts` (demo recruiter, both themes, 390px and 1280px). Run them. Expected: they FAIL or PASS; keep them either way.
- [ ] **Step 2: Restyle the five pages.**
- [ ] **Step 3: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts homes marketplace a11y`. Expected: all pass.
- [ ] **Step 4: Commit.** `git commit -m "feat(recruiter): leaderboard, offers, saved, analytics and settings on the new kit"`

### Task 16: Admin pages

**Files:**
- Modify: `src/app/dashboard/admin/page.tsx`, `users/page.tsx`, `assessments/page.tsx`, `rankings/page.tsx`, `searches/page.tsx`, `activity/page.tsx`, `src/components/admin/admin-ui.tsx`
- Test: `e2e/ui/admin.spec.ts`. Read only, plus one clean-screen test.

**Interfaces:**
- Consumes: `PageHeader`, `ListRow`, `StatusLabel`, `PropertyList`, `EmptyState`, `ErrorState`, `SkeletonRows`, `friendlyError`.
- Restyle `admin-ui.tsx`'s shared pieces onto the kit first; the six pages follow through it. The tables become dense rows of 36–40px.
- The overview keeps the heading `Platform overview` and uses a `PropertyList` plus short lists, with no stat cards.
- Keep `Users`, `Activity log`, `Enable`, `Disable`, `Candidate demo` and `Back to my candidate view`.
- Behaviour does not change.

- [ ] **Step 1: Add the test "admin pages are clean"** to `admin.spec.ts`. It loops over the six routes and calls `expectCleanScreen` in both themes. Run it. Expected: it FAILS or PASSES; keep it either way.
- [ ] **Step 2: Restyle `admin-ui.tsx` and the six pages.**
- [ ] **Step 3: Run the checks and confirm they pass.** Run `npx playwright test -c playwright.ui.config.ts admin a11y` and `backend/.venv/Scripts/python.exe -m pytest backend/tests/test_admin.py -q`. Expected: all pass.
- [ ] **Step 4: Commit.** `git commit -m "feat(admin): admin screens as dense Linear tables"`

### Task 17: Booth, legal pages and final sweep

**Files:**
- Modify: `src/app/booth/page.tsx`, `src/app/booth/board/page.tsx`, `src/components/booth/*.tsx`, `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`
- Test: `e2e/ui/booth.spec.ts`, `smoke.spec.ts`. Read only.

**Interfaces:**
- Consumes: `Button`, `ListRow`, `MarkTicks`, `Panel`.
- **Booth start:** may use larger type, but uses the same tokens. Keep `Full experience…`, `Quick tour…` and `Next visitor`.
- **Board:** a ranked list with mono IDs and `MarkTicks`.
- **Privacy and terms:** a document page with text at most 68ch wide, a page title and section titles. No cards.

- [ ] **Step 1: Restyle the booth, board, privacy and terms pages.**
- [ ] **Step 2: Run the booth suite** on the booth-dev server: `npx playwright test -c playwright.ui.config.ts booth`, then `--last-failed` once. Expected: all pass.
- [ ] **Step 3: Final sweep.**
  - Run `rg -n "rounded-full" src | rg -v "Kbd|chip|count|theme-toggle|avatar"`. Review each hit and turn button and card pills into 6px or 8px corners.
  - Run `rg -n "shadow-\[|transition-all|uppercase|tracking-wide|bg-gradient|from-violet|indigo-" src`. Remove or justify each hit.
  - Rerun the copy sweep from Task 13, Step 7.
- [ ] **Step 4: Full verification:** repeat Task 13, Steps 1–5. Expected: all pass.
- [ ] **Step 5: Commit.** Use `git commit -m "feat(ui): booth and legal pages; final Linear-style sweep"`, then tell the owner cut 2 is done.
