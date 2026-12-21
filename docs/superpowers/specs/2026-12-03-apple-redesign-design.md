# HirdUp apple.com-style redesign: design

3 December 2026. Status: approved by the owner on 3 December 2026. Builds on the unslop pass from earlier the same day, committed as `7fb388d` on `phase-10-docs` (not pushed). The redesign starts from that clean tree.

## Intent

HirdUp is shown to a final-year-project panel in a live demo. The owner wants the screens the panel sees to look like apple.com: big confident type, lots of white space, one product colour, polished motion, and nothing that reads as AI-generated. The goal is a demo that feels designed and consistent from the landing page through to a recruiter sending an interview request.

## Goals

- The landing page reads like an apple.com product page: a centered hero headline, pill buttons, the product shown big and rising into view, a scroll-told story of how a score is earned, one big-number moment, and a tile grid of features.
- Every demo-path screen shares one visual system: same typeface, colours, radii, buttons, page titles and form fields.
- Motion is purposeful and consistent: one hero entrance, scroll reveals only on the landing page, instant press feedback everywhere, reduced motion respected.
- Light and dark mode both work on every touched screen.

## Non-goals

- No backend, API or data-model changes. No new features.
- Screens off the demo path (activity, settings, analytics, projects, leaderboard, saved, post-mortem, the recruiter report print view at `/dashboard/company/candidate/report`, privacy, terms) are not redesigned. They only inherit token changes and must not break.
- No generated images. The product is shown in code.
- No new component library dependency (no shadcn, Radix, Base UI).

## Anti-goals (failure even if it works)

- Looks like a generic SaaS template: identical rounded cards in rows, gradient washes, glows, uppercase tracked labels, sparkle icons.
- Feels like a copy of apple.com with HirdUp's name pasted in. Borrow the qualities (scale, restraint, motion), not Apple's products, imagery or copy.
- Motion that slows the demo: anything that delays reading or clicking, scroll-jacking, reveals on functional app screens.
- Breaking the demo: a changed button label that the e2e or QA scripts rely on, a broken auth or interview flow, a print view that regresses.

## Constraints

- Next.js 16 (App Router, Turbopack), React 19, Tailwind v4 with tokens in `src/app/globals.css` (`@theme` plus `@theme inline` for next/font variables), framer-motion 12.38, lucide-react icons.
- Fonts come from `next/font/google` in `src/app/layout.tsx`.
- Dark mode is class-based through next-themes (`.dark` overrides in `globals.css`).
- `globals.css` print rules target `.md\:ml-\[248px\]` and `.pt-16`. Keep the sidebar width and main offset classes, or update those rules.
- The demo laptop runs Windows.
- These visible strings and selectors are used by `e2e/*.spec.ts` or the QA scripts in `qa/` and must stay as they are:
  - Placeholder `e.g. AI ML FastAPI RAG`.
  - Button names `Search` (exact), `Invite to Interview`, `Send Interview Request`, `Invite Sent`, `Accept` (exact), `Accepted (n)`, `Confirm interview`, `Sign Out`, `Enter Details Manually`, `Create Account`, `Next` (exact), `Submit Answer`, `Finish Assessment`, `Start Assessment` / `Continue Assessment`, `Publish Profile`, `Save Profile`, `Save Draft`, `Retry Report Generation`.
  - Texts `Recommended verified talent`, `Verified Insights`, `Semantic vector match (BERT embeddings + pgvector)`, `Interview confirmed`, `You scored`, `HirdUp verified technical report`, `Communication & confidence`, `name revealed after you send a bid`, `Loading bids...`, `Loading requests...`.
  - Labels `Salary from`, `Salary to`, `Currency / month`, `Role / title`, `Message to candidate`, `Interview mode`, `Interview window`, `Perks (comma separated`, `Full name`, `Graduation year`, `GPA (required`, `Code answer editor`.
  - Placeholders `120000`, `180000`, `Remote Fridays, Laptop, Mentorship`, `Add custom skill`, `Min score`, `Optional comment`.
  - Element selectors `#email`, `#password`, `aside`, `header`, `main`, `article`, `div.bg-rose-50` (invite composer validation box), `aside a[href="/dashboard/student/requests"]`, `getByRole("switch")`.
  - Before renaming any other visible string on these screens, grep `e2e/` and `qa/` for it.

## Approaches considered

1. **Shared kit, then pages (chosen).** Build a small set of shared components and tokens first, rebuild the landing page on them, then move each demo screen onto them. Most work up front; every screen ends up consistent and later tweaks happen in one place.
2. **Restyle page by page.** Change classes inside each page. Faster to start, but ten screens drift and every later change is repeated. Rejected: consistency is the point.
3. **Landing showcase only.** Full treatment for the landing page, light polish elsewhere. Rejected: the demo would change character the moment the panel logs in.

## Decisions made with the owner

- Look: apple.com marketing pages (not Apple app UI). App screens get the same system, sized for work.
- Scope: the demo path (listed under Screens).
- Typeface: Inter with optical sizing (display cut for large text, text cut for body), replacing IBM Plex.
- Accent: the logo violet, used Apple-style for pill buttons and links only. Everything else is black, white and grey.
- Product preview built in code, no generated image.
- Installed skills to apply while building: `frontend-design`, `apple-design`, `animate`, `choreograph`, `animation-performance`, and `web-design-guidelines` as the final review.

## Visual system

### Colour

| Name | Light | Dark | Role |
| --- | --- | --- | --- |
| Paper | `#FFFFFF` | `#000000` | Page background |
| Mist | `#F5F5F7` | `#161617` | Alternate section background, raised surfaces, sidebar |
| Ink | `#1D1D1F` | `#F5F5F7` | Primary text |
| Graphite | `#6E6E73` | `#A1A1A6` | Secondary text |
| Hairline | `#D2D2D7` | `#424245` | Borders, dividers (use sparingly) |
| Violet | `#5B3BE8` | `#7559F0` | Pill buttons, links, focus ring, selection. Text in violet on dark uses `#8B74F7` (`--color-accent-ink`) |

- Semantic colours stay toned: verified green, warning amber, error rose. They mark state only.
- Map these onto the existing token names (`--color-bg-primary`, `--color-bg-secondary`, `--color-text-*`, `--color-border`, `--color-accent*`) so untouched pages follow automatically. Add new tokens only where no existing name fits.
- No gradients on surfaces or text. The one exception is the landing page's dark big-number section, which is solid black.

### Type

Inter via `next/font/google` with the `opsz` axis, weights 400, 500 and 600. Headlines 600 (Apple's semibold), body 400, labels 500. Nothing heavier than 600.

| Role | Size / line height | Tracking | Where |
| --- | --- | --- | --- |
| Hero | 80 / 1.05 desktop, 48 / 1.08 mobile | -0.03em | Landing hero only |
| Section headline | 56 / 1.07 desktop, 36 / 1.1 mobile | -0.025em | Landing sections |
| Tile headline | 32 / 1.12 | -0.02em | Landing tiles, auth page title |
| Intro copy | 21 / 1.4 | -0.01em | Landing subheads |
| Large title | 34 / 1.15 | -0.02em | App page titles |
| Title | 22 / 1.25 | -0.01em | App section titles |
| Body | 17 / 1.47 marketing, 15 / 1.5 app | 0 | Paragraphs |
| Label / caption | 13–14 / 1.4 | 0 | Field labels, meta |

- Numbers use `tabular-nums`. Big score figures use Inter's display cut at 600, not mono.
- IBM Plex Mono stays as `--font-mono` for code (the interview code editor, code samples) and the existing `font-mono` uses on untouched screens, so their widths don't shift. On touched screens, figures move from mono to Inter with `tabular-nums`.
- Sentence case everywhere. No uppercase tracked labels. A short product word above a landing section headline is allowed (apple.com does this), at most once per section, in Graphite at 21px 600, never uppercase.

### Shape and depth

- Buttons: full pill. Inputs: 12px radius. App cards: 18px. Landing tiles and the product frame: 28px.
- Depth comes from Mist versus Paper and from hairlines. Shadows only on the floating product preview and on menus or modals.
- Top bars are translucent: `backdrop-filter: blur(20px) saturate(180%)` over a semi-opaque Paper, with a hairline that appears only once content scrolls under it. Respect `prefers-reduced-transparency` by going solid.

### Motion

- Curves, added as tokens: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`. Replace the earlier `--ease-out-soft`.
- Press feedback on every button: `scale(0.97)` on `:active`, 160ms, ease-out. Hover is a colour change only, gated by `(hover: hover) and (pointer: fine)`.
- Landing hero: one choreographed entrance (headline, then subhead, then buttons, then the product preview rising), 40–80ms between steps, under 700ms total.
- Landing scroll: sections reveal once as they enter (opacity plus a small rise, or a `clip-path` reveal), the product preview scales from about 0.92 to 1 as the hero scrolls, and the evidence story highlights rows as its steps pass. Scroll-linked values use framer-motion `useScroll` / `useTransform` on `transform` and `opacity` only.
- App screens: no scroll reveals. Page content may fade in once on route change (keep or simplify the existing `PageTransition`). Menus, dialogs and the invite composer use the popover and modal recipes from the `animate` skill.
- Springs, where used, are `bounce: 0`.
- `prefers-reduced-motion`: scroll-linked scale, rises and staggers become a short opacity fade or nothing; content is fully visible without JS animation finishing.
- Never animate width, height, top, left, margins or padding. No `transition-all`.

## Shared kit

New or reworked components in `src/components/ui/`. The builder decides exact props.

- **Button**: variants primary (violet pill), secondary (Mist pill with Ink text), and plain link with a trailing chevron (Apple's "Learn more ›" style). Sizes small (32), medium (40), large (48). Works as `<button>` and as a Next `Link`. Press feedback built in. Disabled and loading states.
- **Card**: surface for app screens (Paper on Mist or Mist on Paper), 18px radius, optional hairline, padding scale.
- **PageTitle**: large title, optional one-line description, optional actions on the right. Used at the top of every app screen.
- **Section**: landing page band with vertical rhythm (about 120px desktop, 80px mobile), Paper, Mist or black background, centered max-width container.
- **Reveal**: wraps landing content and reveals it once on entering the viewport, reduced-motion aware.
- **Field**: label, input / textarea / select slot, hint and error text, consistent 44px control height, 12px radius, violet focus ring. Must keep each field's existing `id`, `name`, label text and placeholder.
- **GlassBar**: translucent top bar used by the landing navigation and the app header.
- **SegmentedControl**: Apple-style pill tab group for status filters (requests, offers), if the builder finds two or more places that need it.

Existing shared pieces (`MarketplaceStatusBadge`, `JourneyChecklist`, `CandidateSummaryCard`, `InviteComposer`, `NotificationBell`, `MobileDashboardNav`, `BrandLogo`) are restyled onto the kit, not replaced.

## Screens

### Landing (`src/app/page.tsx`)

```
[ GlassBar: logo · How it works · Features · Rankings ·· theme · Log in · (Sign up) ]

                   Stop applying.
                   Get discovered.
   HirdUp interviews you, scores every answer, and lets recruiters come to you.
          ( Start as Student )     Hiring? Start as a recruiter ›

        ┌──────────────── browser-style frame ────────────────┐
        │  the assessment report: score 82/100, evidence      │   rises in, then scales
        │  rows Q1–Q4, an interview request in PKR             │   0.92 → 1 on scroll
        └──────────────────────────────────────────────────────┘

[ Paper ]  One large centered statement about evidence over resumes.

[ Mist ]   Evidence story (sticky on desktop):
           left: four short steps that scroll past     right: the report card, sticky,
           Answer · Scored · Published · Requested            the matching row highlights

[ black ]           82
           "Verified score, with every answer behind it."   number counts up once

[ Mist ]   Tiles of varied size (not equal cards):
           ┌ wide: Recruiters search by meaning ┐ ┌ tall: Anonymous until they ask ┐
           ┌ Ranked by verified score (5-row example table) ┐ ┌ Interview requests ┐

[ Paper ]  Closing: "Prove it once. Let recruiters come to you."  two pills, demo links
[ Mist  ]  Footer: small Graphite links, © 2026 HirdUp
```

- Keep the existing copy where it is already concrete. Keep the "Sample" and "Example data" labels on mock data.
- Mobile: hero stacks, the frame shows a simplified report, the evidence story becomes a normal vertical sequence without sticking, tiles go single column.

### Auth (`src/app/login/page.tsx`, `src/app/signup/page.tsx`)

- Single centered form column on Paper, logo above, title at tile-headline size, role choice as a SegmentedControl or two pills, Fields, primary pill, demo buttons as secondary pills.
- Remove the decorative left panel's glow, the made-up "James Dalton, CTO" testimonial and similar unverifiable claims. If the left panel stays, it carries a quiet product preview or nothing.

### Onboarding (`src/app/onboarding/page.tsx`, `src/components/onboarding/ai-assistant.tsx`)

- Full-width centered flow on Paper (no card floating on a dark void). Step indicator as a thin progress line plus "Step 2 of 6" in Graphite.
- Resume upload versus manual entry as two large selectable tiles.
- Fields on the kit. Remove sparkles, gradients and uppercase labels from the AI assistant panel; it becomes a quiet side note.

### Interview prep (`src/app/dashboard/student/interview/prep/page.tsx`)

- PageTitle, then the assessment blueprint as one calm card: role, level, number and kinds of questions, time, rules. One primary pill to start.
- Remove violet washes and gradients.

### Interview (`src/app/dashboard/student/interview/page.tsx`)

- Focused full-screen mode already exists. Make it calm: question in Title size, answer area as a large Field, code editor framed cleanly, progress as a thin line plus "Question 3 of 8". Submit as the primary pill.
- No decorative motion. Transitions between questions are a quick crossfade at most.
- The "Analyzing Results" state is a quiet centered status, no spinners stacked with glows.

### Results (`src/app/dashboard/student/results/page.tsx`)

- This is the student's "big number" moment: score at hero scale with a one-line meaning, then sections as Cards with titles: verified skills, matching roles, per-question breakdown, score inputs, how recruiters see it.
- Remove violet-to-indigo gradients (also in `src/lib/report-display-adapter.ts` and `src/lib/demo-data.ts` where they style results).

### Recruiter search (`src/app/dashboard/company/search/page.tsx`)

- PageTitle "Find verified talent", the search Field (placeholder unchanged) with the `Search` button, filters as compact controls, results as `CandidateSummaryCard`s.

### Candidate profile (`src/app/dashboard/company/candidate/page.tsx`)

- Name as large title (anonymous profiles keep the "Candidate #…" name), score and match as large figures, sections as Cards. Keep the "Verified Insights" heading text and the `Invite to Interview` button.

### Dashboard homes (`src/app/dashboard/student/page.tsx`, `src/app/dashboard/company/page.tsx`)

- The first screens after login, already cleaned up in the unslop pass. Move them onto the kit: PageTitle, the next-step panel as a Card with a primary pill, number cards with figures in Inter display at 600, `JourneyChecklist` and `CandidateSummaryCard` restyled. Keep "Recommended verified talent".

### Profile visibility (`src/app/dashboard/student/visibility/page.tsx`)

- PageTitle, publish state and the anonymity toggle (`role="switch"`, keep it) as grouped rows in a Card, Apple Settings style. Publish action as the primary pill.

### Requests (`src/app/dashboard/student/requests/page.tsx`) and offers (`src/app/dashboard/company/offers/page.tsx`)

- PageTitle, status filter as SegmentedControl (button names like `Accepted (1)` unchanged), each request as a Card with company, role, salary in tabular figures, and Accept / Decline pills.

### App shell (both `layout.tsx` files, `MobileDashboardNav`, `NotificationBell`)

- Header becomes a GlassBar. Sidebar on Mist with Finder-style selected rows (rounded Paper row, Ink text). Keep `aside`, `header`, `main`, the 248px width and the `Sign Out` button.

## Verification

- `npx tsc --noEmit` and `npx eslint` on changed files.
- Browser check of every touched screen at 1440 and 375 wide, light and dark, using the `hirdup-frontend-offline-demo` launch config (demo fallback) and, where the backend is available, the normal config. Check the hero entrance and scroll story with reduced motion on and off.
- A `web-design-guidelines` review of the changed files before calling it done, with its findings fixed or listed.
- The e2e specs need the backend and seeded data; run them if the backend can be started safely, otherwise list them as not run.

## Left to the builder

- Exact component props and file names inside `src/components/ui/`.
- Whether scroll reveals use `clip-path` or opacity-plus-rise, per section.
- Spacing values within the 4px grid, and exact breakpoints.
- Whether the SegmentedControl is needed.
- The order of screens after the kit and landing, as long as each screen is finished before the next starts.
- Copy edits that make a screen clearer, as long as the protected strings above are untouched.
