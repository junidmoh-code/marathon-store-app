# The model screens

These exist and work. Open them, read their code, and make yours feel the same. This page says what to notice. Code: `src/next/screens/`.

## 1. Taking an order (`shop.jsx`: shop.browse)

- **Top:** the shop's name in amber over the large title "Order". Pressing it goes to the list of shops. With one shop it is plain text.
- **Search** under the title, always there, with a filter button that opens brand, size and price in place.
- **Segments:** Sneakers, Clothing.
- **Rows:** photo 76, name (two lines at most), price, sizes. No border, no button. The whole row opens the size sheet.
- **Size sheet:** photo, name, price, a grid of sizes. Choosing a size only changes its colour. One amber button at the bottom: "Add Size 8 to Cart".
- **Cart bar:** floats above the tabs, only with something in the cart. It covers nothing: the list ends higher.
- **Checkout sheet:** lines, name, phone, one button. While something is missing the button is off and says what.
- **Taps:** product, size, Add, Checkout, name and phone, Place. The same number as today. That is the rule for every screen.

What to copy: one main action per screen, at the bottom, always in the same place. Words on the button say exactly what will happen.

## 2. The hub's queue (`hub.jsx`: orders.queue)

- **Segments:** Incoming, Ready, No Stock, All, with counts from the list already in memory.
- **Other lists of this hub** come first, as plain rows (`HubLists`), so going to them stays one tap.
- **Day headers** that open and close, with counts; what is open is remembered as today.
- **Row:** photo 60, order number and time, product, size, customer. At the end two small capsules: grey "Out" and amber "Sent". "Sent" is one tap and prints the slip, as today.
- **After a tap:** the row answers at once, leaves, and the rows below glide up. A message at the top says what happened. If saving fails the row comes back and the message says so.
- **Size** can be pressed when another size may be sent instead: it opens a sheet with only the sizes allowed today.
- **Everything else** about an order is behind "..." or on its detail.

What to copy: the one thing people do 200 times a day is on the row. The rest is one step away. Rows never jump under a finger.

## 3. One order (`hub.jsx`: orders.detail)

Photo, name and status first, then grouped rows (item, customer, order), then a fixed bottom area: the main action, and under it two quieter ones. After the main action the screen goes back by itself.

## 4. First screens (`homes.jsx`)

Grouped lists with a grey icon square, a title, sometimes a count. No counts are fetched for show: a number is there only if today's home already has it. A row is there only if the person may open it.

## 5. Settings (`settings.jsx`)

Grouped rows. A switch works at once; there is no Save button unless today's screen has one. Under a group one short sentence says what it does. A value the app does not keep has no row.

## 6. Sign-in (`signin.jsx`)

The one place with its own number pad on the screen, as the shop tills need it. Everywhere else the phone's or till's keyboard is used. Test that a focused field stays visible above it.

## Words

- Titles In Title Case, short: "Stock Audit", not "Stock audit management screen".
- Buttons are verbs: "Send 3 Pairs", "Try Again".
- A message says what happened and what to do: "Not saved. Check the connection and try again."
- Use the word staff use today for a thing. Do not rename their work.
- No exclamation marks, no emoji, no code words such as "RTDB" or "payload".

## The question to ask of every screen

Would a person who knows today's app not recognise it as the old one, take it for an iPhone app, and still do the job with no more taps and no extra typing?
