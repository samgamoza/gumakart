# Orbit hero

A desktop hero for the sellers-and-buyers landing (frontend5): a serif headline over a portrait
wrapped in a turning ring of glass cards. Adapted from 21st.dev, `@floodesign/orbit-cards-hero`.

**Status:** the default hero of the sellers-and-buyers landing on desktop, at `/` (while that
landing is live) and `/frontend5`. `/frontend5?hero=cards` shows the earlier hero for comparison.
With it, the desktop header takes the hero's paper colour and the menu links sit in a pill.

## Files

- `apps/web/components/ui/orbit-cards-hero.tsx`: the component. All words and pictures are props.
- `apps/web/components/marketing/two-sided/OrbitHeroSection.tsx`: GumaKart's words and pictures.
- `apps/web/public/landing/orbit/`: the portrait and a soft texture, both from the original component.
- `TwoSidedLanding` takes `hero` (`"orbit"` by default, or `"cards"`); `app/frontend5/page.tsx`
  reads `?hero=cards`.

## What was changed from the original

- Removed its own nav, the "Trusted by 50,000+ creators" line and the stock faces. Every line now
  says something GumaKart does today.
- Fonts (Inter, Newsreader) come from `next/font`, and pictures from `/public`, instead of about
  150 KB of fonts and images inlined in the script. The component is about 22 KB of source.
- The two buttons are real links (sign up, demo shop).
- The ring stops turning when it is off screen, the tab is hidden, or the visitor asked for reduced motion.

## Phones

The hero is a fixed 1440px picture scaled to the screen, so at phone width its text would be about
4px tall. Below 1024px it is hidden (and its portrait is never downloaded) and the landing shows its
normal headline.

## Before deploying

- **The portrait.** It is the original component's model photo, hot-linked there from 21st.dev's
  file server and copied here. Its licence for commercial use is not confirmed, and a model with
  closed eyes says "calm mind" more than "Filipino seller". Replace it with a cut-out photo GumaKart
  owns (transparent background, about 4:3, head at the centre).
- **The ring pictures** are the sample product photos in `/public/products`.
- To go back to the earlier hero, change the default of `hero` in `TwoSidedLanding` to `"cards"`.
