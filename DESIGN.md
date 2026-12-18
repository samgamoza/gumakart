---
version: 1
name: GumaKart
description: "A bright, phone-first commerce look for Filipino social sellers: a near-white green-tinted canvas (#fbfdfc), deep green-black ink (#0e1b16), and GumaKart emerald (hsl 160 84% 32%, about #0d9668) as the one brand colour, with warm amber (hsl 38 92% 50%) as a small second accent. Headings use Bricolage Grotesque; body text uses Plus Jakarta Sans. White rounded cards (16px radius) sit on the canvas with a soft shadow, and labels are small uppercase micro-labels. The seller console also has a dark mode in green-black, never navy."

scope:
  covers: "kart.guma.one landing and buyer pages, the seller console (admin.guma.one), and the ops console (ops.guma.one)"
  does-not-cover: "seller storefront templates (apps/web/components/storefront/*). Each shop's look is the seller's own brand; do not restyle it to match this file."

colors:
  primary: "hsl(160 84% 32%)"          # emerald, buttons, links, focus
  on-primary: "#ffffff"
  primary-deep: "#047857"              # emerald-700, accent text on white, CTA gradient start
  accent-amber: "hsl(38 92% 50%)"      # small highlights only (buyer pages, charts)
  canvas: "#fbfdfc"                    # hsl(150 20% 99%)
  ink: "#0e1b16"                       # hsl(160 30% 8%)
  ink-muted: "hsl(160 8% 38%)"
  card: "#ffffff"
  muted-surface: "hsl(150 20% 95%)"
  accent-surface: "hsl(152 60% 95%)"   # emerald tint behind selected items
  border: "hsl(150 14% 89%)"
  input-border: "hsl(150 14% 85%)"
  destructive: "hsl(0 72% 51%)"
  focus-ring: "#059669"
  dark:
    canvas: "#08120f"
    card: "hsl(160 24% 9%)"
    field: "#0f1d18"
    ink: "#e6efea"
    primary: "hsl(158 64% 52%)"
    on-primary: "hsl(160 40% 6%)"      # dark ink on bright emerald, white would fail contrast
    border: "hsl(160 14% 20%)"
    focus-ring: "#6ee7b7"

typography:
  display: "Bricolage Grotesque (--font-bricolage), fallback Plus Jakarta Sans"
  body: "Plus Jakarta Sans (--font-jakarta), ui-sans-serif, system-ui"
  mono: "JetBrains Mono, ui-monospace"
  micro-label: "11px, 600, uppercase, letter-spacing 0.12em, muted ink (.pk-label)"
  display-number: "font-display, 30px, 700, tight tracking (.pk-number)"

radius:
  base: "1rem (console), 0.875rem (kart.guma.one)"
  field: "0.75rem (rounded-xl)"
  card: "rounded-2xl"
  pill: "999px"

elevation:
  card: "0 1px 2px rgba(15,23,42,.04), 0 10px 30px -18px rgba(15,23,42,.18)"
  glow-soft: "0 18px 50px -20px rgba(16,185,129,.3)"

motion:
  enter: "gk-rise: 180ms, cubic-bezier(0.2, 0.8, 0.2, 1), 6px rise"
  reveal: "gk-reveal: 450ms opacity + 16px rise on scroll"
  reduced-motion: "all animation and transition switched off"
---

# GumaKart design

GumaKart is the gateway to Guma OS, and its north star is **make sellers famous**. The design should get out of the seller's way, and make the buyer feel like a king. This file describes the look as it is built today, in `apps/admin/app/globals.css` and `apps/web/app/globals.css`. When the code and this file disagree, change both together.

## Visual theme and atmosphere

The look is bright, clean and friendly, never corporate. It uses a green-tinted near-white canvas, white cards and a single emerald colour that carries the brand. Amber appears only as a small warm second accent, for example in the landing page glow, the aurora bands and charts. The landing hero may use soft emerald-to-amber light. Working screens stay plain.

Most users are sellers on a phone, often on mobile data. Every screen is designed at phone width first.

## Colour roles

- **Emerald is for action and the brand.** Use it for primary buttons, links, the focus ring, selected states and the logo. Don't use it as a big decorative background on working screens.
- **Primary buttons** use the `.gradient-cta` fill: #047857 → #059669 → #0f766e. It is dark enough for white text (at least 4.5:1).
- **Accent text on white** uses emerald-700 (#047857). Lighter emerald shades (100–400) are too faint on white; the console remaps them.
- **Amber** is a highlight, never a second brand colour. Never put amber text on a white background at small sizes.
- **Red** (destructive) is only for delete, failed payment and errors.
- **Dark mode** is green-black (#08120f canvas, #0f1d18 fields), never navy or slate. Buttons there use the bright emerald (hsl 158 64% 52%) with dark ink on top.

## Typography

- Headings and big numbers use **Bricolage Grotesque** (`font-display`). Body text, labels and forms use **Plus Jakarta Sans**.
- Body text is at least 14px; inputs are 14–16px with a 44px height (`.guma-field`, `h-11`).
- Section labels are small uppercase micro-labels (`.pk-label`), not big headings.
- Dashboard figures use `.pk-number`. Money is shown as **₱1,234.56**.

## Components

- **Card:** white, `rounded-2xl`, hairline border (`border`), and the soft card shadow. One idea per card.
- **Field:** `.guma-field` gives 44px height, `rounded-xl` corners and an emerald-200 border. On focus it shows an emerald-600 border and a 2px emerald ring. The label is always visible above the field, never just placeholder text.
- **Primary button:** `.gradient-cta` with white text, `rounded-xl`, at least 44px tall. Use one per screen.
- **Secondary button:** white with a border, and emerald text or ink.
- **Chip:** a rounded-full pill with an 11px semibold label.
- **Seller console pages** use `PatternAdminShell` (title plus one-line description) and the sidebar tabs from `apps/admin/lib/dashboard-nav.ts`. Every menu label needs a Taglish entry in `apps/admin/lib/i18n/tl.ts`.
- **Icons:** lucide-react line icons. Never use emoji as icons.

## Layout

- Phone first: one column, a 16px side gutter, and no sideways scroll. Use `grid-cols-[minmax(0,1fr)]` so long words can't push the page wider.
- On desktop the console has the sidebar plus a main area. Editors split into a form column (about 26rem) and a preview.
- Respect safe areas (`.safe-bottom`) for sticky bars and bottom navigation.
- Touch targets are at least 44×44px with 8px between them.

## Depth

The design is mostly flat. Cards lift with the soft shadow only. There is no glassmorphism in the light theme (`.glass` turns into a plain white card). The dark theme may use the frosted `.glass` panels.

## Motion

Motion is short and has a purpose: 180ms `gk-rise` when a panel appears after an action, and a gentle reveal on landing-page scroll. Nothing loops on working screens. `prefers-reduced-motion` turns everything off.

## Accessibility

- Every interactive element has a visible 2px emerald focus outline (`:focus-visible`).
- Text contrast is at least 4.5:1, which is why accent text uses emerald-700 on white and dark ink on the dark-mode emerald.
- Icon-only buttons have an `aria-label`. Errors appear next to the field, in plain words, without blaming the seller.

## Words

- Write short, plain sentences, in English or Taglish for sellers. Never invent reviews, counts or results; sample screens say "Sample".
- Payments are explained in terms of GumaPay checking each payment. The seller's money never passes through GumaKart.

## Do's and don'ts

**Do**
- Keep emerald as the one brand colour, with amber as a small accent.
- Start from the phone layout and the existing components (`.guma-field`, `.gradient-cta`, `.pk-label`, `PatternAdminShell`).
- Keep the light and dark themes in step when you add a surface.

**Don't**
- Don't restyle a seller's storefront template to match GumaKart. Reordering or hiding its sections is fine.
- Don't use navy or slate surfaces in dark mode, purple as a brand colour, or the old Guma One logo.
- Don't add a second primary button, decorative gradients on working screens, or emoji icons.
- Don't copy another company's design system into GumaKart.
