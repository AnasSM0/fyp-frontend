# HirdUp apple.com-style Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give HirdUp's demo-path screens one apple.com-style visual system (Inter, black/white/grey with a violet pill accent, big type, purposeful motion) built on a small shared component kit.

**Architecture:** Tokens live in `src/app/globals.css` under the existing names so untouched pages follow. A kit in `src/components/ui/` (Button, Card, PageTitle, Section, Reveal, Field, GlassBar, SegmentedControl) is built first and shown on a dev-only `/dev/kit` route. Each demo screen is then moved onto the kit, one task per screen group. A separate Playwright config runs UI tests against the offline-demo dev server, so no backend is needed except for recruiter data.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind v4 (`@theme`), framer-motion 12.38, next/font (Inter, IBM Plex Mono), lucide-react, Playwright 1.65.

**Spec:** `docs/superpowers/specs/2026-12-03-apple-redesign-design.md` (approved). Read it before each task; colours, type sizes, radii, curves and screen layouts are defined there and are not repeated here except where a test pins them.

**Skills to load while building:** `frontend-design` (planning each screen), `apple-design` (type, translucency, press feedback), `animate` + `choreograph` (hero entrance, reveals), `animation-performance` (scroll-linked motion), `web-design-guidelines` (Task 12).

## Global Constraints

- No backend, API or data-model changes. No new runtime dependencies. No component library.
- Protected strings and selectors from the spec's Constraints section stay byte-identical; before renaming any other visible string on a touched screen, `grep -rn "<string>" e2e qa`.
- Colours (light / dark): Paper `#FFFFFF` / `#000000`, Mist `#F5F5F7` / `#161617`, Ink `#1D1D1F` / `#F5F5F7`, Graphite `#6E6E73` / `#A1A1A6`, Hairline `#D2D2D7` / `#424245`, Violet `#5B3BE8` / `#7559F0`, violet text on dark `#8B74F7`.
- Map them onto existing token names: Paper `--color-bg-primary`, Mist `--color-bg-secondary` and `--color-bg-subtle`, Ink `--color-text-primary`, Graphite `--color-text-secondary` and `--color-text-muted`, Hairline `--color-border`, Violet `--color-accent`, violet text `--color-accent-ink`.
- Inter via next/font with the `opsz` axis, weights 400/500/600; nothing renders heavier than 600. IBM Plex Mono stays as `--font-mono`.
- Radii: buttons pill, inputs 12px, app cards 18px, landing tiles and product frame 28px.
- Curves: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`; remove `--ease-out-soft`. Press feedback `scale(0.97)`, 160ms. No `transition-all`; never animate width, height, top, left, margin or padding.
- Keep the sidebar at 248px, the `md:ml-[248px]` and `pt-16` classes (print CSS depends on them), and `aside`, `header`, `main` elements.
- Light and dark mode must both work on every touched screen.
- Commit after each task on `phase-10-docs`; never push.

## Review Focus

1. **Entrance animations that never finish** (background tab, slow JS, hydration error): hero and section text must be readable in the server HTML and with JS animation stalled. Earlier today a framer `initial={{ opacity: 0 }}` left the landing preview invisible in a hidden tab. Test in Task 4.
2. **Reduced motion:** with `prefers-reduced-motion: reduce`, every landing section is fully visible at full scale on load and after scrolling, with no transform applied. Test in Task 4.
3. **375px phones:** no horizontal scroll and no clipped primary action on any touched screen. Pinned by `expectCleanScreen` in every screen task.
4. **Dark mode:** touched screens stay legible; text never equals its background and violet text uses `--color-accent-ink`. Test in Task 2 (tokens) and Task 8 (homes in dark).
5. **Keyboard users:** every kit button and link shows a visible focus ring on Tab, and Field errors are announced. Test in Task 3.

---

### Task 1: UI test harness

**Files:**
- Create: `playwright.ui.config.ts`
- Create: `e2e/ui/helpers.ts`
- Create: `e2e/ui/smoke.spec.ts`
- Modify: `playwright.config.ts` (add `testIgnore: ["ui/**"]` so the backend suite ignores UI tests)

**Interfaces:**
- Produces, in `e2e/ui/helpers.ts`:
  - `UI_BASE = process.env.UI_BASE_URL ?? "http://localhost:3101"`
  - `demoLogin(page: Page, role: "candidate" | "recruiter"): Promise<void>` — goes to `/login`, clicks `Candidate demo` / `Recruiter demo`, waits for `/dashboard/student` or `/dashboard/company`.
  - `setTheme(page: Page, theme: "light" | "dark"): Promise<void>` — sets `localStorage.theme` via `addInitScript` before navigation.
  - `expectCleanScreen(page: Page, opts?: { width?: number }): Promise<void>` — asserts: `document.documentElement.scrollWidth <= innerWidth`; no visible element inside `body` has computed `font-weight` > 600; no visible element has `text-transform: uppercase` with `letter-spacing` > 0.05em; no visible element inside `main` has a `background-image` containing `gradient(` (ignores `[data-allow-gradient]`).
  - `backendAvailable(): Promise<boolean>` — `GET ${process.env.E2E_API_URL ?? "http://localhost:8000"}/health` within 1500ms.

- [ ] **Step 1: Write `playwright.ui.config.ts`**: `testDir: "./e2e/ui"`, `baseURL: UI_BASE`, workers 1, timeout 120_000, `expect.timeout` 20_000, Desktop Chrome, no `webServer` (the dev server is started from `.claude/launch.json` config `hirdup-frontend-offline-demo`, which sets `NEXT_PUBLIC_DEMO_FALLBACK=true` on port 3101).
- [ ] **Step 2: Write helpers and `smoke.spec.ts`** with one test `landing loads` (visits `/`, expects `h1` to contain `Stop applying.`) and one test `candidate demo login` (calls `demoLogin(page, "candidate")`, expects URL `/dashboard/student`).
- [ ] **Step 3: Run** `npx playwright test -c playwright.ui.config.ts` with the offline-demo server running. Expected: 2 passed.
- [ ] **Step 4: Commit** `test(ui): add offline Playwright harness for UI checks`.

### Task 2: Tokens and Inter

**Files:**
- Modify: `src/app/globals.css` (`@theme`, `@theme inline`, `:root`, `.dark`, `@layer base`)
- Modify: `src/app/layout.tsx` (fonts)
- Test: `e2e/ui/tokens.spec.ts`

**Interfaces:**
- Produces CSS tokens used by every later task: the colour names in Global Constraints, `--ease-out`, `--ease-in-out`, `--radius-control: 12px`, `--radius-card: 18px`, `--radius-tile: 28px`, `--shadow-float: 0 20px 60px rgba(0,0,0,0.12)`, and type utilities `text-hero`, `text-headline`, `text-tile`, `text-intro`, `text-large-title`, `text-title` with the sizes, line heights and tracking from the spec's Type table (mobile sizes applied by the components with `md:` variants).
- `--font-sans: var(--font-inter), system-ui, sans-serif`; `--font-mono` unchanged.

- [ ] **Step 1: Write `tokens.spec.ts`** with tests:
  - `inter is the interface font`: on `/`, `getComputedStyle(document.body).fontFamily` contains `Inter`; a `.font-mono` element's family contains `IBM Plex Mono`.
  - `light palette`: on `/`, body `color` is `rgb(29, 29, 31)` and `background-color` is `rgb(255, 255, 255)`.
  - `dark palette`: after `setTheme(page, "dark")`, body background is `rgb(0, 0, 0)`, body color is `rgb(245, 245, 247)`, and `getComputedStyle(document.documentElement).getPropertyValue("--color-accent-ink").trim()` is `#8B74F7`.
  - `weights stop at 600`: an element with class `font-bold` injected via `page.evaluate` computes to `600`.
- [ ] **Step 2: Run** `npx playwright test -c playwright.ui.config.ts tokens`. Expected: FAIL on font and palette.
- [ ] **Step 3: Implement** the tokens and swap IBM Plex Sans for `Inter({ variable: "--font-inter", subsets: ["latin"], axes: ["opsz"] })` (variable font, so no `weight` list) in `layout.tsx`; keep `IBM_Plex_Mono`. Add `@media (prefers-reduced-transparency: reduce)` making `.glass` surfaces solid.
- [ ] **Step 4: Run** the spec again. Expected: PASS. Also run `npx tsc --noEmit`. Expected: no output.
- [ ] **Step 5: Commit** `style(tokens): apple.com palette, Inter and motion curves`.

### Task 3: Shared kit and `/dev/kit`

**Files:**
- Create: `src/components/ui/button.tsx`, `card.tsx`, `page-title.tsx`, `section.tsx`, `reveal.tsx`, `field.tsx`, `glass-bar.tsx`, `segmented-control.tsx`
- Create: `src/app/dev/kit/page.tsx` (calls `notFound()` unless `appConfig.devToolsEnabled`)
- Test: `e2e/ui/kit.spec.ts`

**Interfaces:**
- `Button(props: { variant?: "primary" | "secondary" | "plain"; size?: "sm" | "md" | "lg"; href?: string; loading?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>)` — renders a Next `Link` when `href` is set, else `<button>`; heights 32/40/48; `plain` renders text in `--color-accent-ink` with a trailing `ChevronRight`; adds `data-ui="button"`.
- `Card(props: { as?: "div" | "section" | "article"; tone?: "paper" | "mist"; padding?: "md" | "lg"; className?: string; children })`.
- `PageTitle(props: { title: string; description?: ReactNode; actions?: ReactNode })` — renders `<h1>` with `text-large-title`.
- `Section(props: { tone?: "paper" | "mist" | "black"; id?: string; className?: string; children })`.
- `Reveal(props: { children; delay?: number; className?: string })` — content is visible in server HTML; the reveal is a CSS class toggled by `IntersectionObserver` once, and does nothing under reduced motion.
- `Field(props: { label: string; id: string; hint?: ReactNode; error?: string; children: ReactElement })` — clones the child control with `id`, `aria-describedby`, `aria-invalid`; error text rendered with `role="alert"`.
- `GlassBar(props: { as?: "header" | "nav"; className?: string; children })` — class `glass`; shows its bottom hairline only after `window.scrollY > 0`.
- `SegmentedControl<T extends string>(props: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; ariaLabel: string })` — renders `<button aria-pressed>` items so existing role/name selectors like `Accepted (1)` keep working.

- [ ] **Step 1: Write `kit.spec.ts`** against `/dev/kit`:
  - `buttons are pills with press feedback`: primary button `border-radius` resolves to ≥ 9999px or equals half its height; its `transition-property` includes `transform`; primary background is `rgb(91, 59, 232)`.
  - `focus ring is visible`: press Tab until the primary button is focused; its `outline-style` is not `none`.
  - `field links label and error`: `page.getByLabel("Email address")` resolves to the input; the error `Enter a valid email` has `role="alert"` and its id is in the input's `aria-describedby`.
  - `segmented control`: clicking `Accepted (2)` sets `aria-pressed="true"` on it and `false` on `Pending (3)`.
  - `glass bar`: its computed `backdrop-filter` contains `blur`; and `document.styleSheets` contains a `CSSMediaRule` whose `conditionText` includes `prefers-reduced-transparency` and whose rules target `.glass` (Playwright cannot emulate that media feature, so the test checks the rule exists).
  - `kit page is clean`: `expectCleanScreen(page)` at 1440 and 375.
- [ ] **Step 2: Run** `npx playwright test -c playwright.ui.config.ts kit`. Expected: FAIL (404).
- [ ] **Step 3: Implement** the eight components and the kit page (one example of each, labels as used in the tests, long-string examples to show wrapping).
- [ ] **Step 4: Run** the spec, `npx tsc --noEmit` and `npx eslint src/components/ui src/app/dev`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(ui): shared kit with dev showcase`.

### Task 4: Landing page

**Files:**
- Modify: `src/app/page.tsx` (split into `src/components/landing/` files if it exceeds ~400 lines: `hero.tsx`, `evidence-story.tsx`, `score-moment.tsx`, `feature-tiles.tsx`, `report-preview.tsx`)
- Test: `e2e/ui/landing.spec.ts`

**Interfaces:**
- Consumes: Button, Section, Reveal, GlassBar from Task 3; tokens from Task 2.
- Layout, copy and section order exactly as in the spec's Landing wireframe. Recruiter secondary action reads `Hiring? Start as a recruiter` with the plain-variant chevron, linking `/signup?role=recruiter`.

- [ ] **Step 1: Write `landing.spec.ts`**:
  - `hero`: `h1` text is `Stop applying. Get discovered.` (whitespace-normalised); link `Start as Student` has `href="/signup?role=candidate"`; link `Hiring? Start as a recruiter` has `href="/signup?role=recruiter"`.
  - `sections exist in order`: ids `how-it-works`, `features`, `rankings` exist, and their `offsetTop` values increase in that order; the text `Sample` and `Example data` are visible.
  - `demo links`: links named `candidate demo` and `recruiter demo` exist with hrefs `/dashboard/student` and `/dashboard/company`.
  - `server html is readable` (Review Focus 1): `const html = await (await request.get("/")).text()`; the `<h1>` and the report preview markup are present and no ancestor of the `h1` in that HTML has an inline `opacity:0`.
  - `reduced motion shows everything` (Review Focus 2): with `reducedMotion: "reduce"`, scroll to bottom in 400px steps; every `[data-reveal]` element has computed `opacity` `1` and `transform` `none`.
  - `clean at both widths`: `expectCleanScreen` at 1440 and at 375.
  - `dark mode`: `setTheme(page, "dark")`, body background `rgb(0, 0, 0)`, `h1` color `rgb(245, 245, 247)`.
- [ ] **Step 2: Run** the spec. Expected: FAIL on hero copy, recruiter link and reveal attributes.
- [ ] **Step 3: Implement** the landing page per spec: GlassBar nav; centered hero with one choreographed entrance (CSS animations with `animation-fill-mode: both`, 40–80ms steps, under 700ms, so content is visible if JS stalls); product frame using `useScroll`/`useTransform` to scale 0.92→1 on `transform` only, disabled under reduced motion; sticky evidence story on `md:` and up; black score section whose number counts up once via `useInView`; varied-size tiles; closing section; Mist footer.
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS. Then look at it in the browser at 1440 and 375, light and dark, and with reduced motion, and fix anything that looks off.
- [ ] **Step 5: Commit** `feat(landing): apple.com-style landing page`.

### Task 5: App shell

**Files:**
- Modify: `src/app/dashboard/student/layout.tsx`, `src/app/dashboard/company/layout.tsx`, `src/components/dashboard/mobile-dashboard-nav.tsx`, `src/components/dashboard/notification-bell.tsx`, `src/components/ui/page-transition.tsx`
- Test: `e2e/ui/shell.spec.ts`

**Interfaces:**
- Consumes: GlassBar, tokens. Header becomes `<GlassBar as="header">`; sidebar on Mist with selected row as a Paper rounded row (`--radius-control`) and Ink text. `PageTransition` becomes a 200ms opacity-only fade with `--ease-out` and no exit animation.

- [ ] **Step 1: Write `shell.spec.ts`** (candidate demo login):
  - `sidebar`: `aside` width is `248`; the link to `/dashboard/student/requests` exists; the active `Dashboard` row background is `rgb(255, 255, 255)` in light mode.
  - `glass header`: `header` computed `backdrop-filter` contains `blur`.
  - `sign out`: button `Sign Out` visible.
  - `mobile nav`: at 375 wide, opening the menu button shows the nav links and `expectCleanScreen` passes.
- [ ] **Step 2: Run** it. Expected: FAIL on header and active row.
- [ ] **Step 3: Implement** the shell changes in both layouts (recruiter shell must match the student shell).
- [ ] **Step 4: Run** the spec, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `style(shell): glass header and finder-style sidebar`.

### Task 6: Login and signup

**Files:**
- Modify: `src/app/login/page.tsx`, `src/app/signup/page.tsx`
- Test: `e2e/ui/auth.spec.ts`

- [ ] **Step 1: Write `auth.spec.ts`**:
  - `login form intact`: `#email`, `#password` visible; buttons `Candidate demo` and `Recruiter demo` visible; text `James Dalton` count is 0.
  - `signup form intact`: on `/signup?role=candidate`, button `Create Account` visible; the password input with placeholder `Min. 8 characters` exists.
  - `clean`: `expectCleanScreen` at 1440 and 375 on both pages, light and dark.
- [ ] **Step 2: Run** it. Expected: FAIL on the testimonial and clean-screen checks.
- [ ] **Step 3: Implement** per the spec's Auth section using Field, Button and SegmentedControl (role picker; keep `input[name="role"]` if it exists today — check with `grep -n 'name="role"' src/app/signup/page.tsx`).
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `style(auth): centered apple-style login and signup`.

### Task 7: Onboarding

**Files:**
- Modify: `src/app/onboarding/page.tsx`, `src/components/onboarding/ai-assistant.tsx`, `src/components/ui/mesh-background.tsx` (delete it if onboarding was its last user: `grep -rn mesh-background src`)
- Test: `e2e/ui/onboarding.spec.ts`

- [ ] **Step 1: Write `onboarding.spec.ts`** (candidate demo login, then `/onboarding`):
  - `choice step`: button `Enter Details Manually` visible; text matching `/Step \d+ of \d+/` visible.
  - `manual path`: click `Enter Details Manually`; `getByLabel("Full name")` visible.
  - `clean`: `expectCleanScreen` at 1440 and 375.
- [ ] **Step 2: Run** it. Expected: FAIL on step text and clean checks.
- [ ] **Step 3: Implement** per the spec's Onboarding section; keep every existing label, placeholder (`Add custom skill`), and the `Next` / `Save Profile` / `Save Draft` buttons.
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `style(onboarding): full-width calm flow`.

### Task 8: Dashboard homes and profile visibility

**Files:**
- Modify: `src/app/dashboard/student/page.tsx`, `src/app/dashboard/company/page.tsx`, `src/app/dashboard/student/visibility/page.tsx`, `src/components/dashboard/journey-checklist.tsx`, `src/components/dashboard/anonymity-toggle.tsx`
- Test: `e2e/ui/homes.spec.ts`

- [ ] **Step 1: Write `homes.spec.ts`**:
  - `student home`: heading `Dashboard` level 1; `expectCleanScreen` at 1440 and 375, light and dark (Review Focus 4: in dark, the `View all` link color is `rgb(139, 116, 247)`).
  - `visibility`: on `/dashboard/student/visibility`, `getByRole("switch")` visible; `expectCleanScreen`.
  - `recruiter home` (skipped unless `backendAvailable()`): text `Recommended verified talent` visible; placeholder `e.g. AI ML FastAPI RAG` visible.
- [ ] **Step 2: Run** it. Expected: FAIL on clean or colour checks.
- [ ] **Step 3: Implement** per the spec's Dashboard homes and Profile visibility sections with PageTitle, Card, Button.
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS (recruiter test skipped offline).
- [ ] **Step 5: Commit** `style(dashboards): homes and visibility on the kit`.

### Task 9: Interview prep and interview

**Files:**
- Modify: `src/app/dashboard/student/interview/prep/page.tsx`, `src/app/dashboard/student/interview/page.tsx`
- Test: `e2e/ui/interview.spec.ts`

- [ ] **Step 1: Write `interview.spec.ts`**:
  - `prep`: on `/dashboard/student/interview/prep`, a button matching `/Start Assessment|Continue Assessment/` is visible; `expectCleanScreen` at 1440 and 375.
  - `interview screen` (skipped unless `backendAvailable()`): starting the assessment shows `Submit Answer` and a progress text matching `/Question \d+ of \d+/`; `getByLabel("Code answer editor")` exists when a code question appears.
- [ ] **Step 2: Run** it. Expected: FAIL on clean checks.
- [ ] **Step 3: Implement** per the spec's Interview prep and Interview sections; keep `Submit Answer`, `Finish Assessment`, the code editor label and the textarea placeholders that start with `Write your answer here` and `Briefly explain your approach`.
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS. If no backend is available, walk the interview screen manually in the browser and say so in the task report.
- [ ] **Step 5: Commit** `style(interview): calm prep and focused interview`.

### Task 10: Results

**Files:**
- Modify: `src/app/dashboard/student/results/page.tsx`, `src/lib/report-display-adapter.ts`, `src/lib/demo-data.ts`, `src/components/ui/score-ring.tsx`, `src/components/ui/animated-score-ring.tsx` (only the gradient/indigo styling)
- Test: `e2e/ui/results.spec.ts`

- [ ] **Step 1: Write `results.spec.ts`** (candidate demo login, `/dashboard/student/results`):
  - `no gradients or indigo`: `expectCleanScreen` at 1440 and 375, light and dark.
  - `report text intact` (skipped unless `backendAvailable()`): text `You scored` and `Communication & confidence` visible; button `Publish Profile` or `Profile Published` visible.
- [ ] **Step 2: Run** it. Expected: FAIL on gradient checks.
- [ ] **Step 3: Implement** per the spec's Results section: score at hero scale with a one-line meaning, sections as Cards; replace violet-to-indigo gradient class strings in the adapter and demo data with solid tokens.
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `style(results): big-number score and calm sections`.

### Task 11: Recruiter search, candidate profile, requests and offers

**Files:**
- Modify: `src/app/dashboard/company/search/page.tsx`, `src/app/dashboard/company/candidate/page.tsx`, `src/app/dashboard/student/requests/page.tsx`, `src/app/dashboard/company/offers/page.tsx`, `src/components/dashboard/candidate-summary-card.tsx`, `src/components/dashboard/invite-composer.tsx`, `src/components/dashboard/marketplace-empty-state.tsx`
- Test: `e2e/ui/marketplace.spec.ts`

- [ ] **Step 1: Write `marketplace.spec.ts`**:
  - `student requests`: on `/dashboard/student/requests`, status filter buttons are a SegmentedControl (`aria-pressed` present); `expectCleanScreen` at 1440 and 375.
  - `recruiter screens` (skipped unless `backendAvailable()`): `/dashboard/company/search` shows placeholder `e.g. AI ML FastAPI RAG` and button `Search` (exact); a candidate page shows `Verified Insights` and button `Invite to Interview`; opening it shows labels `Salary from`, `Salary to`, `Role / title` and button `Send Interview Request`; submitting empty shows a `div.bg-rose-50` error; `/dashboard/company/offers` has a button matching `/^Accepted/`; all four pass `expectCleanScreen`.
- [ ] **Step 2: Run** it. Expected: FAIL on the requests checks.
- [ ] **Step 3: Implement** per the spec's Recruiter search, Candidate profile and Requests sections. The invite composer keeps its `bg-rose-50` validation box class (restyle around it, and add `dark:` variants).
- [ ] **Step 4: Run** the spec and `npx tsc --noEmit`. Expected: PASS (recruiter tests skipped offline). If no backend is available, check the recruiter screens' loading and error states in the browser and say so.
- [ ] **Step 5: Commit** `style(marketplace): search, profile, requests and offers on the kit`.

### Task 12: Guidelines review and full check

**Files:**
- Modify: whatever the review flags, within the files touched by Tasks 2–11.

- [ ] **Step 1: Run the `web-design-guidelines` skill** on `src/app/page.tsx src/components/landing src/components/ui src/app/login src/app/signup src/app/onboarding src/app/dashboard`. Record findings.
- [ ] **Step 2: Fix** every finding on touched files, or list it with a reason.
- [ ] **Step 3: Run** the whole UI suite `npx playwright test -c playwright.ui.config.ts`, then `npx tsc --noEmit` and `npx eslint src`. Expected: all pass, recruiter/backend tests skipped unless a backend is running.
- [ ] **Step 4: Ask the owner before starting the backend.** The QA database's Neon branch is unconfirmed, so do not start `qa/stack.py` or the backend without their OK. If they approve, run `npx playwright test` (backend suite) and the skipped UI tests with `E2E_API_URL` set.
- [ ] **Step 5: Browser pass** of every demo screen at 1440 and 375, light and dark, plus the landing page with reduced motion; screenshot the landing hero and one app screen for the owner.
- [ ] **Step 6: Commit** `fix(ui): web interface guideline findings`.
