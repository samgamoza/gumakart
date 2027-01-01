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
- GumaFlex's side: `tests/sync.test.js` in the gumaflex repository, with two devices.
- The HTTP routes themselves have no automated test yet.

## Open items

- Files of deleted projects and deleted users stay in the bucket. Nothing cleans them up yet.
- No page in Guma Kart shows or manages this data.
