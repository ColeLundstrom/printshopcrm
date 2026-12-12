# Saved flat fees

In **Pricing → Your prices**, a manager can save flat charges such as screen setup, artwork, digitizing, and rush. Staff can select active fees from **+ Fee / setup line** in the estimate editor. A custom fee line remains available even when the shop has no presets. AI and any external account are optional.

Each selection copies the preset's name, customer description, amount, and taxable choice into an ordinary estimate line. The user may edit that line before saving. A converted invoice inherits the estimate's saved amount. Editing or archiving the preset later changes neither an existing estimate nor an issued invoice. Archiving hides it from new selections; managers can restore it.

The signed-in browser API uses `GET /api/fee-presets` for all staff and `POST /api/fee-presets` or `PUT /api/fee-presets/:id` for managers. These are tenant-scoped session routes, separate from the external `/api/v1` agent API. A manager can set `archived: true` or `false` with `PUT`. Direct changes to `fee_presets` through `PUT /api/settings` are ignored. Up to 100 presets are stored in the shop's own settings database. Existing shops start with an empty list; no estimate, invoice, or log migration is needed.

Presets in this version are **flat amounts**. Percentage fees with a minimum need an explicit definition of eligible job items and are tracked separately. Issued invoice amounts remain tied to their accepted estimates; correct an amount through the existing quote revision and invoice void/reissue flow.
