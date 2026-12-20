# Brand: GumaKart

20 December 2026. Built from the positioning in `marketing.md`, the panel, the competitor map and the design system already in the repo (`DESIGN.md`). Not legal advice on trademarks.

**What this is.** GumaKart already has a name, a logo, colours and type, and they are live. This section does not replace any of them. It checks the name, fills the gaps (promise, tagline, voice, first touchpoints) and lists what to fix.

## 1. The name

**Keep "GumaKart".** It is live on the site, the logo and the code, and nothing in the panel was about the name. Sellers who passed said they had never heard of *Guma One*, which is a problem of being unknown, not of the name. Ten new candidates were not drawn up, because renaming a live product would cost more than it could gain here.

| Question | Answer |
| --- | --- |
| What it says | "Kart" says shopping. "Guma" ties it to Guma One and the other Guma apps |
| Out loud | Four clear syllables, easy in Tagalog and English |
| On a sign or app icon | The mark works small; the full word is long for a 32px icon, so use the mark alone there |
| Risk 1 | People will type "gumacart" with a C |
| Risk 2 | It is written two ways today: "GumaKart" and "Guma Kart". Pick **GumaKart**, one word |
| Risk 3 | "Guma" means rubber or tyre in several languages. Low risk in the Philippines; check before selling abroad |

**Checks only you can finish.** These are public searches. A trademark lawyer confirms them, and nothing is registered until you register it.

- **Trademark (Philippines):** search "GumaKart", "Guma Kart", "Guma" and "Gumacart" at the Intellectual Property Office of the Philippines ([ipophil.gov.ph](https://www.ipophil.gov.ph)) and in WIPO's Global Brand Database ([branddb.wipo.int](https://branddb.wipo.int)), filtered to the Philippines. Classes to check: 9 (software), 35 (online selling and advertising services) and 42 (software as a service). Add 36 for GumaPay (payments) and 39 for BayanGo (delivery). I did not run these searches.
- **Domains:** `guma.one` is yours and in use. `gumakart.com` has no DNS records, which often means it is unregistered; confirm at a registrar. `gumakart.ph` and `gumakart.com.ph` could not be checked this way, because .ph answers for every name, real or not. If they are free, consider registering `gumakart.com`, `gumakart.ph` and the `gumacart` spellings, and pointing them at kart.guma.one.
- **Handles:** check @gumakart on Facebook, Instagram, TikTok and YouTube. Not checked here.
- **Confusion:** no competitor in `competitors.md` has a similar name (Page365, Take App, Prosperna, Shopify, PayMongo, HitPay).

## 2. Promise, tagline and voice

**The promise.** Your buyer sees your price and orders in one link, and the money goes straight to you.

It holds today. It does not promise payment checking, rider booking or more buyers.

**Tagline, three options**
1. **"Isang link, sagot na ang 'magkano po?'"** *(Recommended. It is the positioning in the seller's own words.)*
2. "Sell from your posts. Skip the chat chaos." *(On the landing page today; keep it for English.)*
3. "Presyo, order, bayad: isang link lang."

**Voice**

| The voice is | Do | Don't |
| --- | --- | --- |
| Plain | Short sentences in Taglish or English. Say what happens next | Tech words such as "platform", "ecosystem", "operating system" |
| Malapit, like a fellow seller | "po", first names, the seller's own words ("suki", "magkano po?") | Corporate distance, or forced slang |
| Honest | Say what works today and what is coming. Put "Sample" on sample screens | "Automatic", "guaranteed", "no more fake screenshots", any count or result that is not real |

**Before and after** (one line from `pitch.md`)

- Before: "They see the price, pick the item, fill in their address and choose COD or GCash/Maya straight to your own number."
- After: "Kita agad ng buyer ang presyo. Pipili siya, ilalagay ang address, tapos COD o GCash diretso sa number mo."

## 3. The look (as built)

Source: `DESIGN.md`. Contrast figures were calculated for this section.

| Colour | Hex | Job | Contrast |
| --- | --- | --- | --- |
| Emerald (brand) | #0d9668 | Buttons, links, the logo | White text on it: 3.76 to 1. Fails AA for small text |
| Emerald deep | #047857 | Accent text on white, start of the button gradient | White on it: 5.48. On the canvas: 5.37. Passes AA |
| Ink | #0e1b16 | Body text | On the canvas (#fbfdfc): 17.32. Passes |
| Amber (small accent) | #f59f0a | Highlights and charts only | Ink on it: 8.28, passes. White on it or amber text on white: 2.14, fails |

**One thing to fix.** White text on plain emerald (#0d9668) is 3.76 to 1, under the 4.5 that AA asks for small text. The button gradient starts on the darker #047857, which passes, but it runs through lighter emerald in the middle. Check primary buttons and any small white-on-emerald text, and move them to #047857 where they fall short.

**Type.** Bricolage Grotesque for headings and big numbers; Plus Jakarta Sans for everything else. Both come from Google Fonts under the SIL Open Font License, loaded through `next/font`, so there is nothing to license.

**Logo.** The mark and wordmark exist (`apps/web/public/brand/`). No new logo is briefed. Rules: use the mark alone at 32px; keep it emerald on light or white on dark; never the old Guma One logo; leave each seller's own shop branding alone.

## 4. The first five things a seller or buyer sees

| Touchpoint | What it must do | State today |
| --- | --- | --- |
| The homepage, kart.guma.one | Say the promise in one line, show what works today, mark what is coming | Live. Claims corrected on 20 December 2026 |
| The link preview in Messenger (the "packaging") | Show the shop's name and photo first, so the buyer sees the seller, not a strange company | Not checked. Open a shop link in Messenger and look |
| The order confirmation and "Paid" message | Thank the buyer in the seller's voice, with the order number and what happens next | The "Paid" chat message is built; chat sending waits on Meta |
| The first post | A real shop being set up from a seller's photos, with permission. No claims | Not written; see `marketing.md` |
| The reply to the first complaint | Say sorry once, say what happened in plain words, say what you will do and by when. Never blame the seller or the buyer | Not written. Draft: "Pasensya na po. Ito ang nangyari: … Aayusin namin ito bago mag-…, at babalikan ko kayo." |

## 5. To do

1. Run the trademark, domain and handle checks in section 1.
2. Use "GumaKart" as one word everywhere.
3. Fix small white-on-emerald text that falls under 4.5 to 1.
4. Update one line in `DESIGN.md`: it says payments are explained as "GumaPay checking each payment". That no longer matches the corrected site, which says GumaPay helps the seller check.
5. Look at a shop link's preview in Messenger.

Next: `/founder-ops`, then `/founder-launch`.
