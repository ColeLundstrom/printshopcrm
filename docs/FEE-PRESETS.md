# Saved fees

In **Pricing → Your prices**, a manager can save flat charges such as screen setup, artwork, digitizing, and rush. Staff can select active fees from **+ Fee / setup line** in the estimate editor. A custom fee line remains available even when the shop has no presets. AI and any external account are optional.

Each flat fee selection copies the preset's name, customer description, amount, and taxable choice into an ordinary estimate line. The user may edit that line before saving. A converted invoice inherits the estimate's saved amount. Editing or archiving the preset later changes neither an existing estimate nor an issued invoice. Archiving hides it from new selections; managers can restore it.

The signed-in browser API uses `GET /api/fee-presets` for all staff and `POST /api/fee-presets` or `PUT /api/fee-presets/:id` for managers. These are tenant-scoped session routes, separate from the external `/api/v1` agent API. A manager can set `archived: true` or `false` with `PUT`. Direct changes to `fee_presets` through `PUT /api/settings` are ignored. Up to 100 presets are stored in the shop's own settings database. Existing shops start with an empty list; no estimate, invoice, or log migration is needed.

## Percentage charges

For a rush fee, choose **Percentage of sized items**, enter a rate from 0.01% to 100% and optionally a minimum. **Subtract discounts first** changes the default for new selections. The estimate shows the calculation base and lets staff switch between before and after discounts for that quote. **Use fixed amount** stops recalculation and makes the amount editable.

A 15% fee with a $25 minimum adds $30 on $200 of sized work. With a $20 discount it adds $27 if you select **After discounts**. On $100 it adds $25. A zero base adds nothing.

- Only positive lines with a populated size grid count, including their size upcharges and decoration locations. Separate setup lines, quantity-only work, other fees and tax are excluded. After discounts, all negative line amounts reduce the base to a minimum of zero.
- The calculation rounds once to the shop currency's precision and then applies the minimum. The taxable checkbox controls whether the resulting line is included in taxable sales. Exempt customers retain the existing tax treatment.
- Each estimate keeps a copy of the fee rule. Changing prices or quantities in the editor updates the fee, even after reopening a draft. Saving a commercial change requires fresh approval under the usual revision rules. Saving or archiving a preset cannot change a prior quote or invoice.

The internal preset routes accept `kind: "percent"`, numeric `rate`, optional `minimum` and boolean `after_discounts` in place of a flat `amount`. A percentage line carries its quoted `unit_price`, quantity 1 and a `fee_rule` with those three calculation fields. The server checks the submitted amount against the normalized quote and rejects mismatches. No new tables or background jobs are needed. Use a client and server that both support percentage fees. Older flat-only clients cannot recalculate them.
