# Commerce verification

Use a test store. Record the commit, surface, market, currency, eligibility,
delivery region, active offers and time. Use equivalent published variants,
quantities and plans. Compare the product page, cart and final Shopify checkout
before payment. Keep evidence free of checkout links and customer details.

## Release checks

Run the rows affected by a change on each applicable surface. For a rule
implemented by a Function, run its fixture suite and check the deployed rule
in the test store. A passing unit test cannot establish that the discount is
active or combines with other offers.

| Scenario             | Action                                                                                                                       | Expected outcome                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| UK standard delivery | Use one-time goods with post-line-discount subtotals of £39.99, £40 and £40.01. Use no code.                                 | The bar shows 1p remaining, then free delivery twice. Check the actual standard rate with an eligible UK address.                                                                    |
| Different currency   | Use a non-GBP cart against the GBP threshold.                                                                                | No GBP progress or promise based on an implicit conversion.                                                                                                                          |
| Mixed plans          | Add a one-time item and a subscription. Switch the latter back while trying checkout.                                        | Wait for the change. Confirm the final price and delivery entitlement. Only recurring lines have renewal terms.                                                                      |
| Quantity cap         | With a six-unit rule, split six units across variants and plans of one product. Attempt a seventh.                           | Six is accepted. The extra unit is refused with an accessible explanation. Changing the plan cannot bypass the limit.                                                                |
| Stack discount       | With the three-product offer, use two one-time products, one recurring product and its nested gift. Remove one paid product. | Only the two one-time lines get 10% off initially. The subscription counts once. The gift never qualifies the cart or gets discounted twice. Removing a paid product ends the stack. |
| Expired gift         | Load an eligible product, then withdraw the gift before adding. Repeat with no stock and with the discount disabled.         | Keep the purchase. Never silently add a charged gift. Verify the total and removal controls in the drawer and checkout.                                                              |
| Recovery             | Fail an update or removal, then retry. Repeat a rapid quantity change.                                                       | Communicate the failure and show confirmed quantities. Checkout must reflect the last accepted change.                                                                               |
| Identity             | Sign out, then sign in with a different test account on the same device.                                                     | The second shopper cannot see the first shopper's private cart or account data.                                                                                                      |

A mismatch in a promised price, charge, quantity or renewal blocks that release.
Keep the offer disabled until the owning implementation and checkout agree.
Retest after changing an offer or delivery profile, even without a code change.

## Renewal checks

Checkout shows the first order's delivery charge. A renewal is priced on its own
and can fall below the free-delivery threshold that the first order passed. For
each subscription scenario:

1. Place a test order, then open the subscription's next charge in Recharge.
2. Record its date, frequency, item amounts, delivery line and total.
3. Compare them with every renewal and delivery promise on the product page,
   cart and checkout. Include a subscription bought alongside one-time items
   that took the first order over the threshold.
4. If the next charge doesn't show delivery, mark renewal delivery as
   unverified. Hold the release if any surface promises free or fixed-price
   delivery on renewals.

## Evidence

Record each scenario with the observed subtotal, discounts, standard delivery,
amount due now and any recurring amount, delivery charge and frequency. Include
a redacted screenshot per affected surface and checkout. Explain intentional
differences using
[ADR 0014](adr/0014-commercial-and-experience-parity.md). Mark anything
unavailable as unverified. Keep release evidence on the PR.
