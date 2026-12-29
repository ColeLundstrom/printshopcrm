# PrintShopCRM 2.1.0

Easier to run a day on. This release adds the two things shops coming from Printavo ask for first, their own job statuses and one list of blanks to buy, and fixes the places where the app made people guess.

## New
- **Your own job statuses.** Name them, pick a color, and put each one inside a board column: "Screens to burn" under Prepress, "Ready for pickup" under Shipping. They show on the job, the board and the calendar. A custom rule can email or text the customer when a job gets one. Nothing is added until you add it.
- **Blanks to order.** Every job that has not reached the press and has no order yet, added up by style, color and size. Tick the jobs, copy the list or download it, and order from your supplier. Then record that one order on all of those jobs at once, and receive against each job as before.

## Better
- **Calendar** is in the sidebar, shows the job, customer and piece count, is colored by status, and keeps finished weeks out of the way. Drag a job to another day to change its due date. Undo puts it back. Weeks start on the day your country starts them.
- **Every job says what is next**, with the button that does it: add the art, nudge the customer, order the blanks, open the unpaid invoice.
- **Phones.** Estimates and invoices are short rows instead of tall cards. Messages opens on the list, then the conversation. The board shows one column at a time and each card can be moved from its own menu.
- **Home** says why a job will be late, does not list the same job twice, and shows how many things are waiting in all.
- **Search** finds every main screen by its everyday name, such as calendar, reports, status or blanks.
- Plain words: "2-color Front" in place of "2/0 Front" on screens, "deposit paid" in place of "part".
- Card payment records in Stripe and Authorize.net now carry the invoice number.

## Fixed
- A new shop's first approved estimate did not show on Home. It does now, near the top.
- The guided estimate wrote the garment color where the purchase order could not read it, so the order said no color was found. New estimates and existing ones both read correctly.
- "Request payment" told customers they could pay online even when the shop had no card payments set up. It now asks the shop first, and the email says what is true.
- Orders showed every order as "Estimate" unless someone moved it by hand. Until you move a card, it now follows the job and the invoice.
- Job profit called a catalog guess a "live distributor cost". It now says where the number came from.
- "Simulate reply", a testing button, showed in self-hosted shops without logins. It now shows only in the demo.
- Home told people to nudge a customer who had never been sent a proof.
- A backup whose integrity check failed is no longer kept as a good one, and `npm run doctor` warns about linked data folders a backup would skip.

## Upgrading
Two small tables are added for job statuses. No existing table or record is changed. An upgrade test filled a 1.40.0 shop, opened it with 2.1.0 and compared every record and art file: all identical. 1.40.0 then opened the same data, statuses and all, so a rollback is safe. Your statuses are ignored by the older version and are still there when you come back. Take your normal backup first anyway.

## Limits
- The seven board columns themselves are fixed and cannot be renamed. Your statuses live inside them.
- Statuses are for the shop. Customers do not see them on their order page unless a rule sends a message.
- Statuses are not in the public API yet.
- Blanks to order counts a job as ordered once any order is recorded on it. If you add pieces later, check that job by hand.
- A color typed in words the app does not know is shown as you wrote it and kept on its own row, never merged with another.
- The app does not place supplier orders for you.
- Dragging on the calendar needs a mouse. On a phone, open the job to change its date.
- Percentage fees and saved fee presets are still waiting in their own review and are not in this release.
