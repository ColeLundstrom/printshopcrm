# PrintShopCRM 2.0.0

A new look and three new places to work, on the same database. Nothing is removed: every screen and link from 1.40 still opens.

## New
- **Studio.** Drop artwork once. It checks the file in plain words, removes a flat background without the pale halo, cleans and trims it, shows it on a real S&S Activewear or SanMar garment at real size, packs a print sheet, and saves the proof and print file to the job. Art stays on the device until it is saved.
- **Real garments.** Search a style number and pick from the supplier's own photos and colors, using the shop's S&S or SanMar login. The Studio finds the garment in the photo and scales the print to the supplier's size chart, or to a width you measure. No supplier? Use your own photo of the blank.
- **Print sheets at a true 300 DPI at any length.** The old builder had to lower the DPI on long sheets.
- **Fill from open jobs.** Pulls saved print files from other open DTF jobs onto the same roll.
- **Run Next.** Which jobs can print now, in order, and what each other job is waiting for. Jobs with the same garment sit together when their dates allow it. It reads your records and never moves a job.
- **Bring your data in.** Drop the Printavo Customers and Quotes/Invoices exports together. Each file is recognized, previewed, then added with real balances.
- **Setup checklist with real checks.** A service shows as working only after it answers.

## Fixed
- Printavo's own invoice column names now map without manual matching.
- Security updates to ws, multer, nodemailer, body-parser and qs.
- A link on Home that could not be seen in the light theme.

## For server owners
`CATALOG_SS_ACCOUNT`, `CATALOG_SS_API_KEY`, `CATALOG_SANMAR_USER`, `CATALOG_SANMAR_PASS` and `CATALOG_SANMAR_CUST` are optional. They let shops without their own supplier login look at garments. They never price a quote. `CATALOG_PUBLIC=1` also lets the free mockup maker on your website use them. Check that your supplier allows its photos to be shown that way first.

## Upgrading
No database changes. An upgrade test filled a 1.40.0 shop, opened it with 2.0.0 and compared every record and art file: all identical. 1.40.0 also opened the same data afterwards, so a rollback is safe. Take your normal backup first anyway.

## Limits
- SanMar looks up by style number only, needs the customer number in Settings, and its size chart is not in the data it sends, so its scale is an estimate until you enter the body width. S&S sends a size chart for most styles.
- A photo on a model cannot be measured. The scale is marked as an estimate until you measure it.
- The background tool is for flat backgrounds. Photos need cutting out by hand.
- The Studio opens PNG, JPG, WebP and SVG. Export AI, EPS and PDF first.
- One moderate advisory remains in fast-xml-parser, waiting on a license check of its new dependency.
