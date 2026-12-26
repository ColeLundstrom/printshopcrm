# PrintShopCRM 2.0.0

A new look and three new places to work, on the same database. Nothing is removed: every screen and link from 1.40 still opens.

## New
- **Studio.** Drop artwork once. It checks the file in plain words, removes a flat background without the pale halo, cleans and trims it, shows it on a tee, hoodie, tote or cap at real size, packs a print sheet, and saves the proof and print file to the job. Art stays on the device until it is saved.
- **Print sheets at a true 300 DPI at any length.** The old builder had to lower the DPI on long sheets.
- **Fill from open jobs.** Pulls saved print files from other open DTF jobs onto the same roll.
- **Run Next.** Which jobs can print now, in order, and what each other job is waiting for. Jobs with the same garment sit together when their dates allow it. It reads your records and never moves a job.
- **Bring your data in.** Drop the Printavo Customers and Quotes/Invoices exports together. Each file is recognized, previewed, then added with real balances.
- **Setup checklist with real checks.** A service shows as working only after it answers.

## Fixed
- Printavo's own invoice column names now map without manual matching.
- Security updates to ws, multer, nodemailer, body-parser and qs.
- A link on Home that could not be seen in the light theme.

## Upgrading
No database changes. An upgrade test filled a 1.40.0 shop, opened it with 2.0.0 and compared every record and art file: all identical. 1.40.0 also opened the same data afterwards, so a rollback is safe. Take your normal backup first anyway.

## Limits
- The background tool is for flat backgrounds. Photos need cutting out by hand.
- The Studio opens PNG, JPG, WebP and SVG. Export AI, EPS and PDF first.
- One moderate advisory remains in fast-xml-parser, waiting on a license check of its new dependency.
