# ParaKhata design system: "Mint Breeze"

Feels like a well-kept neighbourhood notebook turned into a calm modern app. Not a SaaS template.

## Palette (CSS variables in globals.css, Tailwind v4 @theme)
--bg: #F3FAF6        page, mint-white
--surface: #FFFFFF   cards
--surface-2: #E8F6EE soft panels
--mint-100: #D2F0E2  --mint-200: #A8E3CB  --mint-400: #5CC9A1
--primary: #2E9E78   buttons, active states
--primary-ink: #1B6B50 pressed, links
--ink: #102B25       text (deep green-black)
--muted: #5E7B72     secondary text
--line: #D5E8DE      borders
--sand: #F6EFDF      ledger-paper accent (khata page)
--due: #E48A2E       dues and warnings (saffron, never pink)
--due-soft: #FBE7CC
--danger: #C8452F    errors, overdue
--ok: #2E9E78        paid and ready
Forbidden: blue, purple, pink, violet, any blue-pink gradient, neon glow.
Gradients only mint-to-mint or mint-to-sand, very soft.

## Type
Display: Bricolage Grotesque. Body: DM Sans. Money and numbers: tabular-nums, DM Sans medium.
Load with next/font, with fallbacks. Install the free Wensity typography and ux-writing skills and follow them.

## Shape and depth
Radius 16px cards, 12px controls, full pills for status. Shadows: one soft mint-tinted layer (0 8px 24px rgba(46,158,120,.10)). No glassmorphism stacks.

## Signature details (what makes it not look generated)
- Khata page: ruled-notebook rows on --sand, ledger columns (Date | Item | Debit | Credit | Balance), a hand-stamped "PAID" mark that animates in.
- Memory panel: "Recalled from memory" card that unfolds like a folded slip, with dated lines and a small source tag.
- Sync badge: pending (amber dot), syncing (soft pulsing mint ring), ready (tick draws in), failed (red with Retry).
- Copy: real shop language ("Dada", "dues", "collect today"), specific empty states. No "Unlock the power of...".
- Icons: Wensity icons (outline). No emoji as icons.

## Motion (framer-motion; respect prefers-reduced-motion everywhere)
Page enter 220ms fade and 8px rise; staggered list entry 40ms; money count-up 600ms;
status transitions spring; buttons press scale .97; drawers slide. Max one "show-off" moment per screen.
Never animate layout in a way that shifts content while typing.

## Components (Wensity UI only)
Install with the Wensity CLI or MCP (`npx wensity@latest init`, `wensity list`, `wensity add <slug>`;
free items via `npx shadcn@latest add @wensity/<slug>`). Use free items only. Do not invent slugs: use `wensity list`.
Primitives (Base UI based): dialog, sheet/drawer, select, tabs, tooltip, toast, input, textarea, date picker, dropdown menu, badge, switch.
Components: pick free animated ones for the metric cards, message input and toasts. Wensity components do not import each other.
If a needed piece is not in Wensity, build it from the primitives in the same style.

## Responsive
Mobile-first. 360px minimum. Bottom tab bar on mobile (Inbox, Customers, Today, Memory); left rail on desktop.
Tap targets 44px. Tables become stacked ledger cards on mobile.

## Accessibility
Contrast AA on mint backgrounds (use --ink on mint, never --mint-400 for text). Visible focus ring in --primary. Keyboard-complete dialogs.