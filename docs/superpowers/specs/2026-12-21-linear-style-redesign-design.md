# HirdUp Linear-style redesign: design

21 December 2026. Status: approach and direction approved by the owner on 21 December 2026. This document replaces the apple.com-style redesign (`2026-12-03-apple-redesign-design.md`) as the visual direction for the whole frontend.

Reference mockup: `docs/superpowers/specs/2026-12-21-linear-style-mockup.html`. Open it in a browser and use its Light/Dark and font switches. It shows the landing page top, student results and recruiter search. Where this document and the mockup disagree, this document wins. Known differences:
- the mockup's coloured Written/Code/Chat dots are now grey;
- the font is Mona Sans;
- dark is the default theme;
- the score band thresholds follow the app (see Score bands);
- per-question marks stay out of 100, as stored (see MarkTicks); the mockup's "out of 10" figures and landing line are placeholders.

## Intent

The owner looked at every screen of HirdUp and felt that it "screams AI": the colours, the layout, the wording, every button. The 3 December apple.com-style pass did not fix it, because copying Apple is now itself a default AI look.

Over several rounds of mockups the owner rejected the following:
- editorial/Swiss and object/trading-card directions (felt like a newspaper or magazine);
- an official exam-report look;
- a plain black-and-white tool (felt "lifeless");
- a lightly cleaned-up version of today's layout (felt "bland");
- Stripe-, Attio- and Raycast-style variations ("too colourful", "straight slop").

The direction the owner chose is a **professional work tool in the manner of Linear**:
- restrained;
- precise;
- dense enough to scan;
- alive through craft (layered surfaces, status glyphs, small precise details), not through colour or decoration.

HirdUp is demonstrated live to a final-year-project panel, then used by students and recruiters. It must feel designed by a person, formal and focused on results.

## Goals

- Every screen (all 34 routes, listed under Screens) shares one Linear-style system: the same tokens, type, shell, controls and status language.
- Results come first on every screen that has them: the score, each mark and its reason, request status.
- Colour is scarce and meaningful: one toned-down violet for action and selection, status colours only for real states, everything else greys.
- Dark mode is the default and is designed first; light mode is equally finished.
- Wording is plain, specific and honest throughout.

## Non-goals

- No backend, API or data-model changes.
- No new product features. The small keyboard behaviours listed under Keyboard are allowed, because they make visible hints true.
- No new runtime dependency. Mona Sans comes through `next/font/google` (verified present in Next's font data). Icons stay on `lucide-react`.
- No generated images.

## Anti-goals (failure even if it works)

- **Any of the AI tells the owner reacted to:**
  - violet or indigo on many elements;
  - gradient surfaces, gradient text, glows or blurred colour blobs;
  - pill buttons everywhere;
  - a row of three or four equal stat cards;
  - score rings;
  - uppercase tracked labels;
  - icon-in-a-circle feature tiles;
  - formula headlines ("Stop X. Start Y.", "It's not X, it's Y");
  - words like unlock, journey, DNA, seamless, elevate;
  - em dashes in UI copy.
- **Colour creep:**
  - multi-colour tag palettes, coloured category chips or coloured avatars;
  - colour used for decoration rather than state.
- **Swapping in the "tasteful default":** cream backgrounds, serif headings, sage or terracotta accents.
- **A keyboard hint for a shortcut that does not work.**
- **Low-contrast selected states.** Today the selected login role and the active sidebar item are dark text on a black pill.
- **Breaking the demo:**
  - a changed label that e2e or QA scripts rely on;
  - a broken auth, interview, publish or invite flow;
  - a recruiter print report that no longer prints cleanly.
- **Invented facts shown as real:** a percentile computed from the score, unverifiable stats, fake testimonials.

## Constraints

- **Stack:**
  - Next.js 16 (App Router, Turbopack), React 19, Tailwind v4;
  - tokens in `src/app/globals.css` (`@theme`, plus `@theme inline` for next/font variables);
  - framer-motion 12, lucide-react;
  - next-themes, class-based (`.dark`), configured in `src/app/layout.tsx` (currently `defaultTheme="light"`).
- **Fonts:** load through `next/font/google` in `src/app/layout.tsx`.
- **Print styles:** `globals.css` print rules target `.md\:ml-\[248px\]` and `.pt-16`. If the sidebar width or main offset changes, update those rules in the same change.
- **Demo machine:** the demo laptop runs Windows and may be on a projector.
- **Existing uncommitted work:** the repo (`D:\fyp-frontend`) is on branch `admin-module` with uncommitted admin-module work (backend routes, `src/app/dashboard/admin/`, `src/components/admin/`, tests). Owner's decision (21 December): run the admin tests, commit that work on `admin-module`, then start the redesign on a new branch from that commit.
- **Deadline:** the demo is within a week of 21 December 2026. The plan must finish the demo path first as its own mergeable cut: tokens and kit, AppShell, landing, login/signup, onboarding, interview, results, publish/visibility, recruiter search, candidate profile, invite, student requests. All other screens follow if time allows. Each group must leave the app working, so the demo can run from whatever has merged.
- **Protected strings:** these visible strings and selectors are used by `e2e/` or `qa/` and must keep their exact text. Before renaming any other visible string, grep `e2e/` and `qa/` for it.
  - **Carried over from the 3 December spec:**
    - Placeholder `e.g. AI ML FastAPI RAG`.
    - Buttons:
      - `Search` (exact), `Invite to Interview`, `Send Interview Request`, `Invite Sent`;
      - `Accept` (exact), `Accepted (n)`, `Confirm interview`;
      - `Sign Out`, `Enter Details Manually`, `Create Account`;
      - `Next` (exact), `Submit Answer`, `Finish Assessment`, `Start Assessment` / `Continue Assessment`;
      - `Publish Profile`, `Save Profile`, `Save Draft`, `Retry Report Generation`.
    - Texts:
      - `Recommended verified talent`, `Verified Insights`, `Semantic vector match (BERT embeddings + pgvector)`;
      - `Interview confirmed`, `You scored`, `HirdUp verified technical report`;
      - `Communication & confidence`, `name revealed after you send a bid`;
      - `Loading bids...`, `Loading requests...`.
    - Labels:
      - `Salary from`, `Salary to`, `Currency / month`, `Role / title`;
      - `Message to candidate`, `Interview mode`, `Interview window`, `Perks (comma separated`;
      - `Full name`, `Graduation year`, `GPA (required`, `Code answer editor`.
    - Placeholders `120000`, `180000`, `Remote Fridays, Laptop, Mentorship`, `Add custom skill`, `Min score`, `Optional comment`.
    - Selectors:
      - `#email`, `#password`, `aside`, `header`, `main`, `article`;
      - `div.bg-rose-50` (invite composer validation box);
      - `aside a[href="/dashboard/student/requests"]`;
      - `getByRole("switch")`.
  - **Added since that spec (from `e2e/ui/admin.spec.ts`, `booth.spec.ts`, `shell.spec.ts` and others):**
    - Buttons:
      - `Candidate demo`, `Back to my candidate view`, `Enable`, `Disable`, `Next visitor`;
      - `Now see it as a recruiter`, `Preparing your profile…`, `Publish anonymously and see it as a recruiter`;
      - `Full experience…`, `Quick tour…`, `Sign in…`;
      - a menu/navigation toggle matched by `/menu|navigation/`.
    - Headings:
      - `Build your verified talent profile`, `Generating Your Assessment Report`;
      - `Platform overview`, `What your score means`.
    - Links: `Activity log`, `Dashboard`, `Recruiter Requests`, `Users`, `See the normal signup page`, a link matching `/what we store/`.
    - The builder must grep the full `e2e/ui/*.spec.ts` set again before changing any label. This list is a starting point, not complete.
- **Tests that assert old visual values:**
  - `e2e/ui/tokens.spec.ts` expects Inter, `rgb(29, 29, 31)` on white, and black in dark.
  - `e2e/ui/kit.spec.ts` expects a pill radius and `rgb(91, 59, 232)`.
  - Possibly landing and shell tests.
  - `e2e/ui/landing.spec.ts` and `e2e/ui/smoke.spec.ts` assert the h1 `Stop applying. Get discovered.`, which this redesign removes. Rewrite those assertions to the new headline. `landing.spec.ts` also expects a `[data-reveal]` element; keep the attribute on the hero entrance or drop that one check.
  - These are expected to change. Update them to assert the new tokens, and keep their intent (font is set, palette is right in both themes, primary button has press feedback and a focus ring).
  - Tests that check labels, flows or accessibility must keep passing unchanged.

## Approaches considered

1. **Token remap and shared kit first, then screens in groups (chosen).** Remap the existing token names to the new values and add the few missing ones. Build the shared components and one app shell, then move the screens over in groups: shell, auth and landing, student, recruiter, admin and booth, the rest. Untouched screens improve immediately through the tokens, and later tweaks happen in one place. This is the same shape as the 3 December redesign, which the codebase is already organised around (`src/components/ui`).
2. **Page by page.** Faster to show progress, but 34 routes drift apart. Rejected: consistency is the point.
3. **Light tweak of the current design.** Swap the font and accent and remove the worst tells. Mocked up and rejected by the owner as bland.

## Decisions made with the owner

- **Direction:** Linear-style work tool, as in the reference mockup.
- **Colour:** violet plus status colours only. The answer-type chips (Written, Code, Chat) are grey.
- **Typeface:** Mona Sans.
- **Default theme:** dark, with the light toggle kept.
- **Scope:** every screen, before the demo.

## Visual system

### Colour tokens

Keep the existing token names so untouched code follows automatically. Values below; add the tokens marked *new*.

| Token | Dark (default) | Light | Role |
| --- | --- | --- | --- |
| `--color-bg-primary` | `#101013` | `#FDFDFD` | Page |
| `--color-bg-secondary` | `#0C0C0F` | `#F6F6F8` | Sidebar, alternate bands |
| `--color-surface` *new* | `#16161A` | `#FFFFFF` | Panels, cards, inputs, menus |
| `--color-bg-subtle` | `#1C1C21` | `#F3F3F6` | Hover rows, active nav item, raised controls |
| `--color-border` | `#2D2D34` | `#DCDCE2` | Control borders, panel outlines |
| `--color-border-subtle` | `#232329` | `#E7E7EC` | Row dividers, section rules |
| `--color-text-primary` | `#EDEDF0` | `#1B1B20` | Text |
| `--color-text-secondary` | `#A0A1AA` | `#62636B` | Secondary text |
| `--color-text-muted` | `#8B8C95` | `#74757D` | Meta text. Must still pass 4.5:1 on its background. |
| `--color-text-faint` *new* | `#6D6E77` | `#95969E` | Non-text only: glyph outlines, placeholder dashes, disabled icons |
| `--color-accent` | `#6F60E0` | `#6656D0` | Primary button fill, focus ring, selection bar. White text on it must pass 4.5:1. |
| `--color-accent-hover` | `#7B6DE6` | `#5646C2` | Primary hover |
| `--color-accent-ink` | `#9789F2` | `#5646C2` | Violet text and indicators (active nav icon, links, score fill end) |
| `--color-accent-light` | `rgba(133,118,236,.13)` | `rgba(102,86,208,.09)` | Selected row, focus halo |
| `--color-accent-border` | `rgba(133,118,236,.38)` | `rgba(102,86,208,.30)` | Focused input border |
| `--color-verified` | `#4CC38A` | `#15803D` | Published, accepted, eligible (glyph; text only where it passes contrast) |
| `--color-warning` | `#E3A43A` | `#B45309` | Pending, waiting |
| `--color-error` *new* | `#EB6E66` | `#C93A32` | Errors, declined, failed |

- The logo keeps its violet bars. Re-tint them to `--color-accent-ink` only if they clash. They are the brand and the owner kept the violet.
- **Status text rule:** next to a status glyph, the label uses `--color-text-primary` or `--color-text-secondary`. The colour sits on the glyph. This avoids low-contrast coloured text and keeps colour scarce.
- **What violet may and may not touch:**
  - May: primary buttons, the active sidebar item's icon and left/selected treatment, focus rings, selected rows, the score bar and ten-tick marks, text links.
  - May not: headings, tags, avatars, backgrounds or decorative icons.
- No gradients anywhere, with two exceptions shown in the mockup:
  - the score band fill fades from `--color-accent-border` to `--color-accent-ink`;
  - the landing product picture fades into the page at its bottom edge.
- Shadows only on floating things (menus, dialogs, the landing product picture). Raised controls use a 1px inset top highlight: `inset 0 1px 0 rgba(255,255,255,.04)` in dark, `.7` in light.

### Type

**Mona Sans** via `next/font/google`, variable weight, used at 400, 500 and 600. Replace Inter in `layout.tsx` and the `--font-sans` mapping.

**IBM Plex Mono** stays as `--font-mono`, but only for:
- the interview code editor;
- code samples;
- candidate and report IDs (`HU-0482`) and question numbers (`Q1`).

Remove mono from every other place it is used decoratively.

| Role | Size / line height | Weight | Tracking |
| --- | --- | --- | --- |
| Landing hero | 52 / 1.04 desktop, 36 / 1.1 mobile | 600 | -0.035em |
| Landing section title | 32 / 1.15 | 600 | -0.025em |
| Score figure | 64 / 0.9 (results), 28–34 in panels | 600 | -0.04em |
| Page title | 20 / 1.3 | 600 | -0.015em |
| Section title | 15 / 1.4 | 600 | -0.01em |
| Body (app) | 14 / 1.45 | 400 | -0.003em |
| Body (landing) | 17 / 1.5 | 400 | 0 |
| Label, control text | 13 / 1.4 | 500 | 0 |
| Meta, column headers | 12 / 1.4 | 500 | 0 |

- **Body size:** app body is 14px rather than Linear's 13px, for projector legibility.
- **Numbers:** all use `tabular-nums`.
- **Case:** sentence case everywhere, with no uppercase labels. Weight never exceeds 600; keep the existing weight cap tokens.
- **Old tokens:** remove the old marketing type tokens (`--text-hero` 80px, `--text-headline`, `--text-tile`, `--text-intro`, `--text-large-title`) or remap them to the table above. Whatever code still uses them must end up on the new scale.

### Shape, density, depth

| Element | Radius | Height | Spacing |
| --- | --- | --- | --- |
| Buttons and inputs | 6px | 30px default, 38px large (landing, auth), 26px small (row actions) | 4px base unit |
| Panels and cards | 8px | — | 16–20px inside panels |
| Dialogs, menus, the landing product picture | 12px | — | — |
| List rows | — | 40–44px | — |
| Table rows | — | 36–40px | — |
| Pages | — | — | 22–26px around page content |

- **Full pills** only for counters (the sidebar request count), neutral chips and the theme switch.
- **Surfaces** are layered: sidebar, page, panel and raised control are each one step apart. Use 1px borders, not shadows, to separate them.

### Motion

- **Timing:** colour and opacity transitions take 120–160ms with `--ease-out`. Press feedback is `scale(0.98)` at 120ms. Never `transition-all`. Never animate layout properties.
- **App screens:**
  - no scroll reveals, count-up numbers or ring animations;
  - route changes may fade content in once (≤150ms);
  - menus and dialogs use a short scale-and-fade from their origin.
- **Landing:**
  - one calm entrance of headline, text, buttons, then the product picture, under 500ms total;
  - no scroll-linked scaling, sticky storytelling or count-ups.
- **Reduced motion:** with `prefers-reduced-motion`, nothing moves; content is fully visible without JS.

### Keyboard

Show a key hint (`<kbd>`) only where it works.
- **`Ctrl K`** (`⌘K` on Mac): focuses the existing header or sidebar search field. No new command palette.
- **`/` on recruiter search:** focuses the search input.
- **`A` / `D` on a focused or selected pending request:** Accept or Decline. Recruiter request lists and the student results request panel are the minimum. If the builder cannot make A/D reliable everywhere a request appears, drop those hints rather than show dead ones.
- **Typing in a field:** shortcuts must not fire while focus is in an input, textarea or the code editor.

## Shared kit (`src/components/ui/`)

Rework existing pieces and add the missing ones. The builder decides exact props.

- **Button:**
  - variants: primary (violet fill), secondary (surface with border and inset highlight), ghost (text only, subtle hover), danger (error colour, for destructive confirms only);
  - sizes: small, default, large; works as `<button>` and as a Next `Link`;
  - optional trailing `Kbd`; disabled and loading states;
  - press feedback and focus ring built in.
- **Kbd:** small key cap in `--color-bg-subtle` with a border. On a primary button it is translucent white.
- **StatusGlyph:** 14px SVG.
  - Shapes:
    - published/accepted/eligible = filled circle with check;
    - not published/draft = dashed circle;
    - pending/waiting = half-filled circle;
    - declined = circle with a cross;
    - error = filled circle with an exclamation mark.
  - Colour comes from the status tokens. Always paired with a text label or an `aria-label`.
  - Replaces `MarketplaceStatusBadge`'s pill look and every coloured status pill.
- **MarkTicks:** ten small bars for a per-question score. Takes the stored 0–100 score and fills `round(score / 10)` bars. Violet fill, `--color-border` empty. The number beside it stays as stored (`79/100`), so `coding-split.spec.ts` strings like `AI part 65/100` keep passing. Has an accessible text equivalent ("79 out of 100").
- **ScoreBand:** a thin bar for a 0–100 score, with the band name. Uses the app's real thresholds (see Score bands).
- **Chip:** neutral only. Surface fill, border, secondary text, an optional 7px grey dot. Used for answer type, skills and filter values. No colour variants.
- **Panel:** surface, 8px radius, border. Optional header row (title left, meta or actions right). Replaces `Card` where cards stay at all. Many current cards should become plain sections with rules.
- **PageHeader:** the 46px top bar of each app screen. Breadcrumb (current item in primary text), optional ID in mono, optional sample marker, actions on the right.
- **PropertyList:** label/value rows (label muted, 92px column) for the right-hand properties panel.
- **ActivityTimeline:** dots and a hairline. The newest item may use the accent dot.
- **ListRow / list group header:** the Linear list.
  - Grid row, hover in `--color-bg-subtle`, selected row in `--color-accent-light` with a 2px violet inset left edge.
  - Group headers on `--color-bg-subtle`, with a glyph, a label and a count.
  - Row actions may reveal on hover or selection, but must also be reachable by keyboard focus and stay visible on touch screens.
- **Field:**
  - restyle the existing component: 30px (app) or 38px (auth) controls, 6px radius, focus = accent border plus accent-light halo;
  - keep each field's `id`, `name`, label text and placeholder;
  - errors in `--color-error` with `aria-describedby` (tests check this).
- **SegmentedControl:** restyle. The selected segment is surface or raised with primary text, never dark text on a dark fill. This fixes the login role switch bug.
- **EmptyState / ErrorState / loading:**
  - Empty: a one-line statement of what is missing plus the next action.
  - Error: plain language plus Retry.
  - Loading: skeleton rows in `--color-bg-subtle`, not spinners stacked with text.
  - Never show raw messages like "Failed to fetch". Map them to "Couldn't reach HirdUp. Check the backend is running, then retry." or a similarly specific line.
- **AppShell:** one shared shell for student, company and admin layouts.
  - **Sidebar (196–210px, `--color-bg-secondary`):**
    - logo and account initial;
    - search field with `Ctrl K` hint, per role:
      - student: the existing search input (`src/app/dashboard/student/layout.tsx`);
      - recruiter: a field that, on Enter, opens `/dashboard/company/search` with the query, reusing the existing search page;
      - admin: no search field and no `Ctrl K` hint;
    - nav items with 16px lucide icons in `--color-text-muted`, plus counts;
    - sections with small muted titles;
    - footer with role and `Sign Out`.
    - Active item: `--color-bg-subtle`, primary text, icon in `--color-accent-ink`.
  - **Mobile:** the existing mobile nav, restyled to match.
  - Keep `aside`, `header`, `main` landmarks, and the requests link `href`.
- **Retire or stop using on app screens:** `score-ring`, `animated-score-ring`, `animated-counter`, `glass-bar` (top bars become solid with a bottom border), `reveal` (landing only, or removed). Update `src/app/dev/kit` so it shows the new kit (`kit.spec.ts` drives it).

Existing shared pieces are restyled onto the kit, not replaced:
- `CandidateSummaryCard` becomes a list row or compact panel;
- `InviteComposer`;
- `NotificationBell`;
- `JourneyChecklist` becomes a checklist of rows with glyphs;
- `MobileDashboardNav`;
- `BrandLogo`;
- `Breadcrumbs`, which feeds PageHeader;
- `SampleBadge`, a small neutral "Sample" marker;
- `OfflineGradingMarker`;
- `IntegrityFlags`;
- `TranscriptView`;
- `AssessmentEvidence`.

## Score bands

Use the app's existing thresholds from `verdictForScore` in `src/lib/report-display-adapter.ts`:

| Band | Score |
| --- | --- |
| Insufficient | below 45 |
| Needs Work | 45 to 64 |
| Adequate | 65 to 79 |
| Strong | 80 to 89 |
| Excellent | 90 and above |

ScoreBand shows these. The mockup's 50/70/80 labels were placeholders. `percentileForScore` produces a percentile from the score alone ("top 5% of all assessed candidates"); that is an invented statistic and must not be shown. Remove it from the UI, or show a percentile only if it is computed from real data.

## Copy rules

- **Plain and specific.** Say what happens and what the user can do. Sentence case. No em dashes. No exclamation marks.
- **No formula headlines.** Remove "Stop applying. Get discovered." and "A resume says what you have done. HirdUp shows how you think."
- **No banned words:** unlock, journey, DNA, seamless, elevate, supercharge, empower, cutting-edge, next-level.
- **No developer notes in the UI.** "Backend unavailable. Showing local demo profile state." and "Demo fallback mode is showing local report data." are removed from user-facing screens.
  - Sample data keeps its small neutral "Sample" marker, so the demo stays honest.
  - The builder may keep a presenter-only indicator if one already exists in the demo controls.
- **Keep the protected strings exactly**, even where they don't follow these rules (for example title-case button labels like `Publish Profile`). Change other copy freely.
- **No unverifiable claims.** The 3 December removals stay removed: student counts, ratings, "hired at" logos, fake testimonials.

## Screens

All routes. Every app route uses AppShell and PageHeader. The notes say what is specific to each.

### Public

- **Landing (`/`):**
  - Nav: logo, How it works, For recruiters, Rankings; Log in, Sign up (primary).
  - Hero, left-aligned: headline plus muted continuation (mockup), one paragraph, then the two existing links with their current names, `Start as Student` (primary large) and `Hiring? Start as a recruiter` (secondary large). `landing.spec.ts` matches those names.
  - Copy must not say marks are out of 10. Use something like "Every answer gets a mark and the reason for it."
  - Product picture: the recruiter list built in code with sample data, fading into the page at the bottom.
  - Three-fact row with small violet icons: one interview, every answer marked, requests not applications.
  - Then, kept short:
    - "How a score is earned" as a plain four-step list next to a compact results panel;
    - the existing rankings section restyled as a list;
    - a closing line with the two actions;
    - the footer.
  - Remove the black big-number band, the feature tiles and the sticky evidence story.
  - Keep the section ids `how-it-works`, `features` and `rankings` in that order: `id="features"` moves to the three-fact row.
  - The compact results panel keeps the heading `Assessment report` (visible without JavaScript) and the `Example data` marker, and the `candidate demo` / `recruiter demo` links stay.
  - Mobile: single column; the product picture becomes a simplified list.
- **Login and signup (`/login`, `/signup`):**
  - Single centered column on the page background with the logo, the page title, the role SegmentedControl (fixed contrast), Fields, a primary large button and the demo buttons as secondary.
  - No decorative side panel.
- **Privacy and terms:** a calm document page, max 68ch, page title, section titles, body text. No cards.
- **Booth (`/booth`, `/booth/board`):**
  - Public-screen mode, so type may scale up, but the same tokens and shell language apply.
  - The board is a list with ranks, IDs and MarkTicks or scores.
  - Keep all booth strings.

### Onboarding (`/onboarding`)

- Full-width calm flow. "Step 2 of 6" in muted text plus a thin violet progress line.
- Resume upload versus manual entry are two selectable rows or panels with a radio feel, not tiles with big icons.
- Fields on the kit.
- The AI assistant panel becomes a quiet side panel with no sparkles or gradients.

### Student

- **Dashboard:**
  - Replace the four equal stat cards with a "Next step" panel: one sentence and one primary action.
  - On the right, a properties panel: score (or "Not assessed yet"), visibility glyph, pending requests count.
  - The journey checklist becomes a row list with glyphs.
  - Recent activity uses ActivityTimeline. No dashes for missing values: say what is missing.
- **Assessment prep:** PageHeader, the blueprint as one panel (role, level, number and kinds of questions, rules), and one primary `Start Assessment` / `Continue Assessment`. Error state per the kit.
- **Interview:**
  - Focus mode stays.
  - Question at section-title size. Thin violet progress line plus "Question 3 of 8".
  - Answer field on the kit. The code editor is framed in a panel with Plex Mono.
  - `Submit Answer` is primary.
  - The analysing state is a quiet centered status line with a skeleton.
  - No decorative motion; at most a quick crossfade between questions.
  - Keep camera consent and integrity components working, restyled.
- **Results:** as the mockup.
  - Score figure, one-line meaning, band name, ScoreBand.
  - Answers list with MarkTicks, mark and one-line reason.
  - Right panel: PropertyList (visibility, marketplace, role, level), the pending request with Accept/Decline, ActivityTimeline.
  - `Publish Profile` in the PageHeader.
  - Keep "You scored" text if tests need it (it may sit visually hidden only if the test still passes; prefer keeping it visible in the meaning line).
- **Post-mortem:** same structure as results, focused on what to improve per answer.
- **Visibility:** PropertyList of what recruiters see, the anonymity switch (`role="switch"`), the publish action, and a preview of the candidate row exactly as recruiters see it.
- **Requests:** a list grouped by status (pending, accepted, declined), each with role, salary line, mode, and Accept/Decline (with A/D).
- **Activity:** full-page ActivityTimeline.
- **Projects:** a list of rows. The editor is a form on the kit.
- **Settings:** grouped form sections with rules between them, no cards inside cards.

### Recruiter (company)

- **Dashboard:** a "Recommended verified talent" list (keep that text) as ListRows, sent-requests summary as a short list, and a properties-style summary. No stat-card row.
- **Search:**
  - As the mockup: PageHeader `Find verified talent`, the search input (placeholder unchanged, `/` hint), `Search` button, filter chips.
  - Results grouped by status with glyph, ID, role and level, neutral skill chips, MarkTicks or score, and `Invite to Interview` revealed on hover, focus or selection.
  - Keep the semantic-match text where it appears.
- **Candidate profile:**
  - Detail layout like results, from the recruiter's side.
  - Candidate number as the title for anonymous profiles, score and band, answers with marks and reasons, `Verified Insights` section, integrity flags restyled.
  - Right panel: properties plus the `Invite to Interview` action and the InviteComposer (dialog or panel).
- **Candidate report (`/dashboard/company/candidate/report`):**
  - On screen it adopts the tokens.
  - In print it must render black on white, without the sidebar, with `HirdUp verified technical report` intact.
  - Check print preview before and after.
- **Leaderboard:** a ranked list (rank, ID, role, score with MarkTicks).
- **Offers:** a list grouped by status with glyphs. Keep `Accepted (n)` and the related strings.
- **Saved:** the same ListRow pattern as search.
- **Analytics:**
  - Charts drawn in greys with the violet for the highlighted series only, using real numbers.
  - No decorative sparklines.
  - If a chart has no data, use the empty state.
- **Settings:** like the student settings.

### Admin (`/dashboard/admin/*`)

- **Pages:** Overview (`Platform overview`), users, assessments, rankings, searches, activity (`Activity log`).
- **Layout:** dense tables in the ListRow and table style, with status glyphs, PageHeader actions and empty and error states. The overview uses a properties-style summary and short lists, not stat cards.
- **Dependency:** this module is uncommitted work; the redesign must not change its behaviour.

### Dev

- **Kit (`/dev/kit`):** the showcase of the new kit, kept in sync for `kit.spec.ts`.

## Verification the builder must do

- **Commands:**
  - lint and `next build`;
  - the offline UI suite (`npx playwright test -c playwright.ui.config.ts` against the offline demo server on port 3101);
  - the e2e suite.
- **Tests:** update only tests that assert old visual tokens; label, flow and a11y tests pass unchanged.
- **Screens:** check each in both themes at desktop and mobile widths, including the selected and active states, for 4.5:1 text contrast.
- **Print:** check the print preview of the candidate report.
- **Demo path:** walk it in the offline demo:
  - landing;
  - signup or login;
  - onboarding;
  - interview;
  - results;
  - publish;
  - recruiter search;
  - candidate profile;
  - invite;
  - student accepts.

## Left to the builder

- Exact component props and file split.
- The exact lucide icon for each nav item.
- Whether score figures on panels use MarkTicks, a number or both, as long as the results page and search follow the mockup.
- Which cards become plain sections. The default is fewer containers.
- Order of the screen groups after the kit and shell, as long as the demo path is finished before off-path screens.
