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

## Switching prototypes

A thin bar above the navigation on every page shows the current prototype name (**Prototype A**, **B**, **C**, **D** or **E**). Click it to open a dropdown and switch to another prototype, or open the **📖 Menu** page at the bottom of the list. The dropdown works with the keyboard too: arrow keys move between options, and Escape closes it.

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
details are my own. Switch between variants with the prototype switcher in the thin bar above the navigation.
All variants use the same fake data, actions and rules.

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

## Variant C: expo and prep stations (`variant-c.html`)

A third layout in the spirit of Toast-style KDS screens: a light screen per station plus an Expo screen,
age-coloured ticket headers, and a select-then-act bar. "In the spirit of", not a copy: no Toast branding,
and the colours and layout details are my own.

- **Screens**: Expo, Station A, Station B, Station C (each order belongs to one station in the fake data).
- **Station screens** show that station's Placed and In Prep tickets. Tap an item to select it, then
  **Fulfill item**. When every item is fulfilled, the ticket is fulfilled (marked Ready) automatically.
  **Double tap** a ticket, or use **Fulfill (mark ready)** in the bar, to fulfill the whole ticket.
- **Expo screen** shows every open ticket. Tickets still in the kitchen show which station and how many items are done.
  Ready tickets get a green footer with the pickup bay. Fulfill a ready ticket at Expo to mark it picked up.
- **Ticket header colour** by age since placed: dark under 8 min, amber from 8 min, red from 12 min. On Expo, ready tickets are green.
- **Recently fulfilled** toggle shows tickets fulfilled on that screen in the last 30 minutes, with **Unfulfill**.
  **Recall** brings back the last fulfilled ticket.
- **All Day** replaces the tickets with large counts per dish for the current screen. Tap a dish to return to the
  tickets with every ticket that still needs it highlighted.
- The action bar also has **Order details** and **··· More** (delay, cancel, contact, print label).

Assumptions specific to Variant C: the 8 and 12 minute thresholds, the 30 minute recently-fulfilled window,
fulfilling at a station means "Ready" and fulfilling at Expo means "Picked up", and fulfilling the first item
moves a Placed order to In Prep.

## Variant D: paged tickets and bump bar (`variant-d.html`)

A fourth layout in the spirit of Clover-style KDS. Clover's public pages list features (multi-level
fulfillment, expo mode, item level routing, color-coded order status, prep time reporting, a programmable
bump bar) but do not show the screen in detail, so the layout here is my own reading of those features,
not a copy. No Clover branding.

- **Levels**: **Level 1 · Prep** shows New and Preparing tickets. **Level 2 · Expo** shows every open ticket;
  only Ready tickets can be bumped there, which marks them picked up.
- **Item routing**: each dish is routed to a station (from the Menu data). On the Prep level, **Items for**
  Station A, B or C shows only that station's items on each ticket, with "+N items at other stations".
  With All stations, each item shows a small station tag. On Expo, each ticket shows per-station progress.
- **Status colours**: blue New, amber Preparing, green Ready, red Late (12 min or more since placed, or past the pickup ETA).
- **Paged grid**: 8 tickets per page in a 4 by 2 grid, oldest first, paged instead of one long rail (very long tickets can still push the page down). Bumping a
  ticket slides the next one into its place.
- **Bump bar** along the bottom, also on the keyboard: ← → select a ticket (or press 1 to 8), Enter bumps,
  R recalls the last ticket bumped on this level, D opens details, PgUp and PgDn change page.
  On Prep, the first bump starts a New ticket and the second marks it Ready.
- **Prep metrics** strip: open, late, average prep time, percent ready on time, picked up. Computed from the fake data only.
- Tap an item to strike it through. **···** on each ticket opens delay, remove items, cancel, contact and print label.

Assumptions specific to Variant D: the 12 minute late threshold, 8 tickets per page, the station routing per dish,
and that Expo can only bump Ready tickets.

## Variant E: Prototype B in Material Design style (`variant-e.html`)

The same ticket rail as Prototype B, with the same behaviour and code, restyled using Material Design 3
as the style reference: light colour roles filled from the Material Blue palette (Blue 500 #2196F3), Roboto, Material Symbols icons, a segmented button for
Open and Completed, an M3 switch for Pause new orders, tonal ticket headers, an extended FAB for Simulate order,
a snackbar for Undo, and M3 shapes for menus, the side sheet and dialogs.

- Fonts and icons load from Google Fonts. Without a connection, icon names may show as plain words.
- Ticket colours keep B's meaning but use M3-style container colours: blue for fresh tickets (under the
  first timer), amber from the first timer, red from the second, and green for Ready.
  The green and amber containers are my own picks in the M3 tonal style, not official M3 tokens.
- The ticket colour key is in **Settings**, under Timers, instead of the header. It updates as you change the timer values.
- Display settings are shared with Prototype B in the same browser, because E reuses B's settings.

## Pause new orders (all variants)

Every variant has a **Pause new orders** switch in the top bar.

- Turning it on opens a short confirm: pause for 15 min, 30 min, 1 hour, or until you resume, with an optional reason.
- While paused, a banner shows the reason, when orders resume, and a countdown, with a **Resume now** button. Simulating a new order is disabled.
- Orders already in the queue are not affected and can be worked as usual.
- Timed pauses end on their own with a toast. Turning the switch off resumes at once, with no confirm.
- The pause is stored in localStorage (`kds-pause`), so it is shared by A, B and C in the same browser.

## Remove items (partial cancel, all variants)

**Remove Items** in the order's ··· menu takes some items off an order without cancelling it.

- Tick the items to remove. For lines with a quantity over 1, choose how many to remove.
- A reason is required (Out of stock, Station closed, Customer request).
- You can't remove every item: the modal points you to Cancel Order instead. Completed and cancelled orders can't be changed.
- Removed items stay visible, struck through with a "Removed" tag, on the drawer (A) and the tickets (B, C). The table and board show an "N removed" tag. Tray count drops if a person has no items left.
- The change is logged in the order's activity, and a toast offers Undo.

## Menu view (`menu.html`)

A light item library in the spirit of a Square-style POS, opened from **📖 Menu** at the bottom of the prototype dropdown on every page.

- Category rail (All items plus 6 categories with counts), an All / Available / Sold out filter, and search.
- Item tiles show a colour per category with the item's initials, its station and prep time. No prices (subsidised cafe pilot).
- Tap a tile to open the detail panel: description, station, prep time, dietary tags, ordered today, and in open orders.
- The **Available** switch marks an item sold out, with Undo. Sold-out tiles are greyed with a "Sold out" badge. **Mark all available** clears the list.
- Sold-out items are stored in localStorage (`kds-soldout`). **Simulate new order** in A, B and C skips them. Orders already placed are not changed; the detail panel points to Remove Items for those.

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
| Pause new orders | 15 / 30 / 60 min or until resumed; optional reason (Kitchen at capacity, Out of key ingredients, Short-staffed, Equipment issue); existing orders unaffected | `app.js` `PAUSE_REASONS` |
| Remove items | Allowed while Placed, In Prep or Ready; reason required; at least 1 item must stay; customer notification not modelled | `app.js` `removeModal` |
| Menu items | Categories, stations, prep times, dietary tags and descriptions are invented placeholders | `data.js` `MENU_INFO` |

Cafe names other than "Marketplace Borregas" are placeholders. People's names are invented.

## Not in scope

No real POS or app connection, no persistence, no login, no other KDS tabs. "Contact", "Print" and "Cancel"
only change the prototype's own state; nothing is sent anywhere.
