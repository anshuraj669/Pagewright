# Bob's Bikes: a shop that is broken on purpose

This folder is a test, not a demo shop. Bob's Bikes is in `neighbourhood.members.json`,
but its `business.json` has mistakes an owner could make by editing the file by hand, so
the build (`packages/neighbourhood/make-neighbourhood.mjs`) refuses to list it. The page
shows it under "1 shop is waiting to join", with every reason.

Each mistake gets a message from `checkBusiness()`, the same check the "Add your shop" form uses:

| Field | Mistake |
| --- | --- |
| `kind` | "bike shop" is not one of the kinds |
| `area` | missing |
| `timezone` | "Demo Town" is not a time zone |
| `hours.monday` | "monday" instead of "mon", and "9am-6pm" instead of a list of times |
| `offerings[0].price` | "£8" is text, not a number |
| `currency` | missing, though an item has a price |
| `contact` | no email, phone or WhatsApp |

To fix it, an owner opens this `business.json` in "Add your shop", which points at each
mistake, and downloads the corrected file. The tests in
`packages/shop-kit/test/demo-shops.test.mjs` check that these mistakes stay.
