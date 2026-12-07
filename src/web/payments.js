/**
 * Which billing provider this deployment is wired to, and what the plan page
 * does without one.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * THE CASE FOR BEING BLUNT HERE
 *
 * Billing is the one place where a plausible-looking stub does real damage. A
 * checkout button that leads somewhere pretend produces an organisation that
 * believes it is subscribed, a subscription row nobody is paying for, and a
 * conversation about a refund later. A page that says "no payment provider is
 * configured" produces a question, which is the correct outcome.
 *
 * So there is no fallback. With no provider:
 *
 *   · The plans are still listed, with what each includes, because that is
 *     information rather than a transaction.
 *   · There is no checkout button, and the page says why — and says what to do
 *     instead, which is to email a person who will set the plan up and invoice
 *     for it. That is not a stub: it is a slower route to the same place, run
 *     by somebody who knows it is running. The thing this file refuses to do is
 *     imply that a payment has happened when none has.
 *   · Everything already paid for keeps working. The entitlement check reads
 *     the subscription row, not this file.
 *
 * The owner's decision, on 30 October 2026: launch without a payment provider
 * rather than wait for one. A free account is a real account and the trial is
 * computed from the organisation's own creation date, so the only thing missing
 * is self-service checkout. When a provider is wired this message stops being
 * reachable on its own — nothing else here has to change.
 *
 * `grantDemonstration` is the deliberate exception and is not a payment: it
 * marks a subscription as a demonstration so the worked example can show the
 * whole product, and `billing.status` reports `demonstration: true` so no screen
 * can mistake it for a paying customer.
 */

import { fakeBillingProvider } from '../billing/fake.js';

/**
 * Where somebody is sent to upgrade while no provider is wired.
 *
 * In the product, deliberately, and not on the TekAIDA marketing site — the
 * same rule `EMAIL_FROM` follows in `.env.example`. It is only worth printing
 * if somebody is actually reading that mailbox, which is a line in `CHECKLIST.md`
 * and not something this file can check.
 */
export const BILLING_CONTACT = 'support@raiseroom.app';

export const NO_PROVIDER = {
  says: 'Upgrading is arranged by hand at the moment, so there is no checkout button here.',
  detail: `Email ${BILLING_CONTACT} saying which plan you want and we will set it up and invoice `
        + 'you. Everything already subscribed keeps working — entitlements are read from your own '
        + 'subscription record rather than from a provider. Nothing you have recorded is ever locked '
        + 'away from you in any case, including after a subscription ends.',
};

export function providerFor(req) {
  return req?.ctx?.payments ?? null;
}

export function providerConfigured(req) {
  return Boolean(providerFor(req));
}

export { fakeBillingProvider };
