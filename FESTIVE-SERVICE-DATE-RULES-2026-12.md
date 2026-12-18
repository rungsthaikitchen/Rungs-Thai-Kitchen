# Festive hours and date-specific booking deadlines

Confirmed schedule: 23 and 30 December ordinary 17:00–21:00; 24 and 31 December 17:00–20:00 with a 15:00 ordering deadline; 25/26 December and 1/2 January closed; normal Wed–Sat hours from 6 January. All times Europe/London. Normal delivery-only policy and kitchen/delivery capacity checks remain in force.

## Release sequence (manual approval required)

1. Review the website and order-backend PRs. Require successful CI and inspect the Cloudflare Preview at desktop/mobile sizes. No production booking modifications are necessary for a visual review.
2. Deploy the **empty** schema `sql/service-date-rules.sql` with normal migration review to staging first, and then to production only after authorisation. New rules are inactive until inserted. Check the public read-only role and service role write access. The public data contains only service dates, times, closed flags, and optional customer-facing text.
3. Deploy order-backend support for the new service-control actions, then the website. Confirm Admin → Pre-order cut-off loads. Existing blackout controls still use the original endpoint/actions.
4. Check orders against the agreed schedule again, and activate the six dates with `sql/service-date-rules-festive-2026.sql`. It aborts if an existing non-cancelled order conflicts or if a date already has a rule; do not overwrite existing rules. The website contains the published 2026 festive schedule as a conservative fallback, including the 15:00 deadline; a verified database row with a cleared deadline wins over the fallback.
5. Verify Admin displays both deadlines, closed dates, a normal date with no rule, and the existing 24 December fully booked period. Review availability without placing a live test order. SQL fixture checks enforce exact cut-off at the database clock; a stale checkout cannot create a new order after the cutoff.

## On the day

At 12:00 review bookings/kitchen workload. At 15:00 new same-date orders close automatically. If capacity permits, Admin → Pre-order cut-off → select the service date → set a new deadline or **Remove deadline**. Existing closed hours, capacity and fully booked periods are not removed. Customers can refresh available times.

New order inserts are checked server-side; existing orders can be confirmed or completed after a deadline. A changed fulfilment slot must still respect the date's published closing hours. Browser lookup errors use the announced festive schedule but the database remains authoritative. A custom deadline does not change delivery fee, booking engine or customer details.

## Reversibility

For the festive dates, prefer Admin deadline removal/extension instead of deleting rules. Removing a deadline keeps closing time intact. Roll back the website/backend PRs separately if necessary; production database rules continue to protect new order inserts. If the rule table or trigger needs removal, explicitly review current bookings and operating-hours enforcement first. Do not delete the underlying orders or existing booking blackouts.

The decorative snow and festive notice run 18 December–2 January (London date), then automatically hide. Visitors can toggle snow, and reduced-motion preference, checkout/menu and hidden tabs pause it. The production theme was not enabled during development.
