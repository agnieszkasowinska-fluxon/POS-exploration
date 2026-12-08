# KDS prototype: Orders (default tab)

Clickable prototype of the kitchen display system (KDS) Orders tab for the Google Food pilot.
For internal use. All data is fake and resets when you reload the page.

Source of requirements: FigJam board "Google Food Pilot", section **Orders (Default Tab)**.

## Run it

No build step and no dependencies. Open `index.html` in a browser, or serve the folder:

```bash
cd kds && python3 -m http.server 8765
```

Then open http://localhost:8765.

## What you can click

- **KPI cards**: Pending orders, In prep, Upcoming demand (trays due in the next 30 min), Action required. Clicking a card filters the table.
- **Search** by order #, host name, group member, dish, cafe, station or pickup bay.
- **Status tabs**: All, Placed, In Prep, Ready for Pickup, Delayed, Completed, Uncollected (with counts).
- **Table** with 6 columns: Order & Time, Customer / Group, Items & Trays, Target ETA, Status & Action, and a "···" menu.
- **One-tap action**: Start Prep, then Mark Ready, then Mark Picked Up. Each action shows a toast with **Undo**.
- **"···" menu**: Contact Customer, Push ETA Delay, Print Order Label, Cancel Order with Note.
- **Delay rules**: a reason is required before pushing (+5 or +10 min), and only 1 delay per order.
- **Cancel** requires a note to the customer.
- **Board view**: switch between **Table** and **Board** (kanban) next to the status tabs; the choice is remembered in this browser. Columns are Placed, In Prep, Ready for Pickup and Completed, each with an order and tray count. Drag a card to any column to move it (Undo available), or use the button on the card. Search and status tabs filter the board too. Cancelled orders appear only in Table view.
- **Order detail drawer**: click anywhere on a row or card outside the buttons (or focus it and press Enter). Shows location and pickup bay, serving style, notes, group members with their items per tray, and an activity log.
- **Simulate new order** and **Reset demo** in the top bar.

## Variant B: ticket rail (`variant-b.html`)

A second layout, styled after common commercial KDS screens such as Square KDS: one ticket per order in a
column grid, oldest first. It is "in the style of", not a copy: no Square branding, and the colours and
details are my own. Switch between the two with the **Variant A / Variant B** link in the top bar.
Both variants use the same fake data, actions and rules.

- **Ticket header** shows host and group size, a running timer, order #, trays, pickup bay and ETA.
  Its colour follows the timer: green, then yellow after 10 min, then red after 15 min (time since placed).
  Ready tickets turn blue, and turn red again if uncollected.
- **Tap the header to bump** the ticket to its next stage (Start prep, then Ready, then Picked up), with Undo.
- **Tap an item** to strike it through as made. The footer shows how many items are left.
- **Open / Completed** tabs. Completed tickets can be **Recalled** back to Ready.
- **All Day** panel: total quantity of each dish still to make across Placed and In Prep tickets. Tap a dish
  to highlight every ticket that still needs it.
- **Settings**: 4, 5 or 6 columns; colour by time since placed or by time to pickup ETA; yellow and red
  thresholds. Settings are remembered in this browser.
- **"···" menu** adds **Order details** (opens the same drawer as Variant A) to the usual actions.

Assumptions specific to Variant B: the 10 and 15 minute thresholds, and colouring by time since placed by
default (the Figma focuses on pickup ETA, which is available as a setting).

## Assumptions (not in the Figma, please review)

| Rule | Value in prototype | Where |
|---|---|---|
| An order is **Delayed** when | past its ETA and still Placed or In Prep | `app.js` `isDelayed` |
| An order is **Uncollected** when | Ready for more than 15 min | `UNCOLLECTED_AFTER_MIN` |
| ETA timer turns amber | 5 min or less left | `AMBER_WITHIN_MIN` |
| Pending queue shows "Busy" | 15 or more Placed orders | `BUSY_QUEUE_AT` |
| Trays per order | one tray per person in the order | `data.js` |
| Delay reasons | Station Rush, Ingredient Shortage, Equipment Issue, Large Group Order | `data.js` |
| Cancel quick reasons | Out of stock, Station closed, Customer request, Duplicate order | `app.js` |

Cafe names other than "Marketplace Borregas" are placeholders. People's names are invented.

## Not in scope

No real POS or app connection, no persistence, no login, no other KDS tabs. "Contact", "Print" and "Cancel"
only change the prototype's own state; nothing is sent anywhere.
