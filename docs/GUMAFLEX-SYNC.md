# GumaFlex: projects saved to the Guma One account

GumaFlex (the ad maker at `gumaflex.vercel.app`) keeps a seller's workspaces and projects in the
browser. Guma Kart keeps a copy for the account, so the same work opens on another phone or
computer. Guma Kart only stores and returns what GumaFlex sends; it does not read the projects.

Status: built 1 January 2027. Not live until migration 0064 is applied, the admin app is
deployed, and `VITE_GUMA_SYNC=1` is set on the GumaFlex Vercel project (in that order).

## What is kept

- **`flex_docs`**: one row per workspace or project, for one user. `data` is the document as
  GumaFlex saved it, with each photo replaced by `{ "$file": "<sha256>" }` (or `$data` for the
  logo). `updated_ms` is GumaFlex's own clock.
- **`flex_files`**: the photos, once per user, in the uploads bucket at
  `flex/<user_id>/<sha256>`. Private: only `/api/flex/files` serves them.
- **Not kept**: video clips and the seller's own songs. They are large and stay on the device
  they were added on. GumaFlex never sends them.

Rows belong to the user, not the shop, because a Guma One account need not have a shop. Deleting
the user deletes both tables' rows (the files in the bucket are left; see Open items).

## Endpoints (`apps/admin/app/api/flex`)

All take the Guma One access token as a Bearer token. Only a token issued to the `gumaads`
client (or `gumaads-dev` locally) is accepted, so another Guma app's token can't read a seller's
projects. CORS allows the registered addresses of that client only. No cookies.

| Call | Does |
|---|---|
| `GET /api/flex/docs` | Lists every document (`kind`, `id`, `updated`, `deleted`) and the file hashes held |
| `GET /api/flex/docs/<kind>/<id>` | Returns `{ data, updated }`; 404 if missing or deleted |
| `PUT /api/flex/docs/<kind>/<id>` | Body `{ data, updated }`. Saves if it is not older than what is stored; else 409 |
| `DELETE /api/flex/docs/<kind>/<id>?updated=<ms>` | Leaves a deleted marker, so other devices remove their copy |
| `PUT /api/flex/files/<sha256>` | Body is the picture. Its SHA-256 must equal the address |
| `GET /api/flex/files/<sha256>` | Returns the picture |
| `GET /api/flex/shop` | The caller's own shop and its products on sale (see below) |
| `GET /api/flex/shop/image/<productId>` | The photo of one of those products |

## The seller's own shop (read only)

GumaFlex fills a selling kit from the seller's Guma Kart shop: names, prices, photos and the
address buyers order from. Nothing here writes to the shop.

- `GET /api/flex/shop` returns `{ shop: { name, url }, products: [{ id, title, price, hasOptions,
  url, hasPhoto }] }`. `shop` is `null` (and `products` empty) unless the caller is the owner
  or staff of a shop whose status is `active`.
- Only products with status `active`, newest first, at most 200 (`FLEX_SHOP_PRODUCTS`). `price`
  is the base price; `hasOptions` says the product has sizes or colours. `url` is the product's
  page on the storefront.
- `GET /api/flex/shop/image/<productId>` sends the product's photo (its first active variant's,
  else the first in its gallery) with GumaFlex's CORS headers, so the browser app can draw it
  on a card. 404 unless the product is on sale in the caller's own shop. The photo is read
  through `readProductImageBuffer`, which checks it is one of that shop's uploads, and the type
  is told from the bytes (JPG, PNG, GIF or WebP).
- Queries: `getFlexShop` and `getFlexProductImage` in `packages/db/src/queries/flex.ts`.
- GumaFlex turns this on with `VITE_GUMA_KART=1`.

## "Make an ad" from a product

In Products, a product on sale that has a photo gets **More → Make an ad in GumaFlex** (for staff
who may do marketing). It opens `<GumaFlex>/?kart=<product id>` in a new tab
(`gumaflexAdUrl` in `apps/admin/lib/utils.ts`; the address is `NEXT_PUBLIC_GUMAFLEX_URL`, default
`https://gumaflex.vercel.app`). The link carries only the id.

GumaFlex keeps the id for that tab through sign-in, reads the product from `/api/flex/shop`
with the seller's own token, and opens "Make my ads" with the photo, price, shop name and the
product's order link filled in. It needs `VITE_GUMA_KART=1`; without it, or for a product that is
hidden or belongs to another shop, GumaFlex says so and the seller adds photos by hand.

## Rules

- **The newer copy wins**, by `updated`. Two devices changing the same project at once: the
  later save replaces the earlier one whole. There is no merging.
- **A clock more than a day ahead is refused**, or it would win every later save.
- **Limits per account** (`FLEX_LIMITS` in `packages/db/src/queries/flex.ts`): 600 documents,
  400 KB per document, 8 MB per picture, 400 MB of pictures. Pictures are JPG, PNG, WebP or GIF.
- Queries are in `packages/db/src/queries/flex.ts`; every one takes the user id from the checked
  token, never from the request.

## Tests

- `packages/db/src/flex.test.ts`: what a request may name (unit).
- `packages/db/src/flex-store.test.ts`: saving, the newer copy winning, deletes, limits and
  keeping users apart (needs a local Postgres; in `test:integration`).
- `packages/db/src/flex-shop.test.ts`: the shop link: owner and staff see their products on sale,
  a buyer or a suspended shop sees nothing, and a photo is found only for the caller's own
  product (needs a local Postgres; in `test:integration`).
- GumaFlex's side: `tests/kart.test.js`, and `tests/sync.test.js` in the gumaflex repository, with two devices.
- The HTTP routes themselves have no automated test yet.

## Open items

- Files of deleted projects and deleted users stay in the bucket. Nothing cleans them up yet.
- No page in Guma Kart shows or manages this data.
