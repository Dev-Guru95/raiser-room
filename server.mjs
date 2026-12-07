/**
 * The production entry point, and the one file a deployment has to edit.
 *
 *   node --experimental-sqlite server.mjs
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY THIS FILE EXISTS SEPARATELY FROM boot.js
 *
 * `src/web/boot.js` reads configuration, checks it, opens the database and
 * listens. It knows nothing about which model provider, which email provider or
 * which payment provider a deployment uses, and it should not: every one of
 * those is a decision about a vendor, and a vendor name compiled into the
 * application is a vendor nobody can change without a code review.
 *
 * So the three sockets are here, in one file, at the top, each with the contract
 * it has to satisfy written next to it. A deployment fills them in and changes
 * nothing else.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT HAPPENS IF THEY ARE LEFT EMPTY
 *
 * The product runs. The advisor pages say the advisor is not configured, the
 * translation pages say the same, and the plan page says checkout is not
 * available — each in a sentence, on the page, rather than as a broken button.
 * Everything else works: the fact store, the data room, extraction, conflicts,
 * generation, sharing, the cadence, the export.
 *
 * That is deliberate. A product that will not start without three vendor
 * accounts is a product nobody can evaluate.
 */

import { boot } from './src/web/boot.js';

// The adapters. Written against the contracts and tested in
// `test/vendors.test.js` with the HTTP call injected; none has ever spoken to
// a vendor. Each is imported here and nowhere else, which is what keeps every
// vendor name out of the rest of `src/`.
//
// Uncomment an import and its block below once you have the credentials. A
// socket left null is a capability the product says it does not have, on the
// page concerned, in a sentence.
// import { whopProvider } from './src/billing/whop.js';
import { anthropicAdvisor, anthropicTranslator } from './src/advisor/anthropic.js';
import { postmarkEmailer } from './src/email/postmark.js';
import { findPython, pythonSeedkitRunner } from './src/seedkit/python.js';

// ───────────────────────────────────────────────────────────── 1 · advisor ──
//
// The contract is `src/advisor/interface.js`. An implementation is an object
// with `answer({ question, passages })` returning `{ text }`.
//
// WHAT THE CALLER GUARANTEES, SO AN IMPLEMENTATION DOES NOT HAVE TO:
//   · The question has already been screened. A question asking for a
//     benchmark, a valuation or an introduction never reaches here.
//   · The passages are the only material it may use. They come from the
//     corpus in `src/knowledge/`, which is in git and versioned.
//   · The answer is validated after it returns, and a claim that is not
//     supported by a passage is rejected and retried once. An implementation
//     cannot talk its way past that by being confident.
//
// WHAT AN IMPLEMENTATION MUST NOT DO:
//   · Receive the organisation's facts, documents or data room. It is sent the
//     question text and the corpus passages, and that is all the privacy policy
//     says it is sent.
//
// To wire one: write the HTTP call to the provider in a file under
// `src/advisor/`, export a factory, import it here, and pass it below.
// Conditional on the key, exactly as the emailer below is, and for the same
// reason: with no key this is null, the advisor page says so in a sentence, and
// nothing else in the product changes. Half a configuration is the thing to
// avoid — a provider that refuses every call looks identical to one that works
// until somebody asks it a question.
const advisor = process.env.MODEL_API_KEY
  ? anthropicAdvisor({
    apiKey: process.env.MODEL_API_KEY,
    // Pin the model. "Whichever is newest" means an answer that passed the
    // validator last week can start failing it on a Tuesday for no reason
    // anybody can see, and every stored answer records which model produced
    // it so that it stays explicable after the model is replaced.
    model: 'claude-sonnet-5-5',
  })
  : null;

// ──────────────────────────────────────────────────────── 2 · translator ──
//
// The contract is `src/translate/interface.js`.
//
// THE RULE THAT MATTERS: every figure is removed from a passage before it is
// sent and put back after it returns. A translation that comes back with a
// number in it is rejected. That is enforced in `src/api/localisation.js`, not
// here, and it is the reason the privacy policy can say a translation provider
// never holds a figure from a customer's accounts.
// The same key as the advisor: it is one account at one provider, and asking
// for two would be inventing a distinction the vendor does not make.
const translator = process.env.MODEL_API_KEY
  ? anthropicTranslator({
    apiKey: process.env.MODEL_API_KEY,
    model: 'claude-sonnet-5-5',
  })
  : null;

// ────────────────────────────────────────────────────────── 3 · payments ──
//
// The contract is `src/billing/interface.js`. Whop is the intended provider.
//
// FOUR THINGS IT HAS TO GET RIGHT:
//   · `checkoutUrl({ planKey, term, orgId })` — where to send somebody.
//   · `portalUrl({ providerRef })` — where somebody manages or cancels. Without
//     it the plan page says cancellation is not available here rather than
//     offering a link to nothing.
//   · `verify({ rawBody, signature, headers })` — the webhook signature, checked
//     before the body is parsed. An unverified webhook is a way for anybody to
//     grant themselves a plan.
//   · The plan ids. The product's plan keys are FREE, RAISEROOM and FIRM; the
//     provider's product ids are its own, and the mapping belongs in the
//     implementation rather than in the domain.
//
// The webhook endpoint already exists and is tested against a fake provider,
// including replay and out-of-order delivery. What is missing is the signature
// check against a real one.
const payments = null;
// const payments = whopProvider({
//   apiKey: process.env.BILLING_API_KEY,
//   webhookSecret: process.env.BILLING_WEBHOOK_SECRET,
//   // The product's plan keys on the left, the provider's product ids on the
//   // right. FREE needs no entry: nobody is sent to a checkout to pay nothing.
//   plans: {
//     RAISEROOM: process.env.BILLING_PLAN_RAISEROOM,
//     FIRM: process.env.BILLING_PLAN_FIRM,
//   },
//   // Which of the two key derivations the provider uses is the one detail
//   // the adapter could not confirm from the documentation. Send one real
//   // webhook from the dashboard; if it is refused, change this to 'standard'.
//   keyFrom: 'literal',
// });
//
// The endpoint to register with the provider is POST /webhooks/billing.

// ────────────────────────────────────────────────────────────── 4 · email ──
//
// The contract is `src/email/interface.js`. An implementation is an object with
// `send({ to, subject, text, html, tag })` returning `{ id }`.
//
// THIS ONE IS DIFFERENT FROM THE OTHER THREE. Leave the advisor out and a
// feature is absent. Leave this out and somebody who forgets their password
// cannot get back into their own account: the reset page says so plainly rather
// than accepting a request it cannot act on, which is the only honest thing it
// can do, but it is still a locked-out customer.
//
// WHAT THE CALLER ALREADY GUARANTEES, SO AN IMPLEMENTATION DOES NOT HAVE TO:
//   · Every message is composed from the catalogue in `src/email/messages.js`,
//     which is in git and tested. A subject line is never written at a call
//     site, so a figure from a customer's accounts cannot reach a provider.
//   · The shape is checked before you are called — one address, a subject, a
//     plain-text body, and no newline in a header.
//   · A failure on the password-reset path is swallowed on purpose. That form
//     must answer identically whether or not the address has an account, and a
//     502 from here would fire only for addresses that do.
//
// WHAT IT MUST NOT DO:
//   · Hold a figure, a fact, a document name or a counterparty's name. The
//     privacy policy names an email provider as a sub-processor and says what
//     it receives; `test/email.test.js` holds the catalogue to it.
//
// Vendor-side, and the reason to start it early: domain verification, SPF,
// DKIM and DMARC records, and sender warm-up. None of it is hard and none of
// it is fast.
//
// To wire one: write the HTTP call to the provider in a file under
// `src/email/`, export a factory, import it here, and pass it below.
// Conditional, and deliberately so. With no token set this is null and the
// reset page says there is no way to send a link — which is the honest thing
// for a developer machine and for any deployment where the account is not open
// yet. Configuring half of it is the one thing that must not happen: a provider
// that refuses every send looks identical to one that is working, right up to
// the first locked-out customer.
const emailer = process.env.EMAIL_SERVER_TOKEN
  ? postmarkEmailer({
    serverToken: process.env.EMAIL_SERVER_TOKEN,
    // Must be verified at the provider, or at a domain whose records are
    // published. Until then every send is refused with `sender_unverified`.
    from: process.env.EMAIL_FROM,
  })
  : null;

// ───────────────────────────────────────────────────────────────────────────

// ───────────────────────────────────────────────────── 5 · the Seed runner ──
//
// The contract is `src/seedkit/interface.js`. It runs one of the eleven Seed
// skills vendored under `.claude/skills` — the raise workspace behind
// `/org/:org/raise`.
//
// THIS ONE IS NOT A VENDOR, which is why it is detected rather than configured.
// The other four sockets are an account somebody has to open; this is a Python
// interpreter that is either on the host or is not. Asking a deployment to set
// SEEDKIT_PYTHON=python3 would be asking it to tell us something we can find
// out for ourselves, and getting it wrong produces the one state worth
// avoiding: a Run button that fails the first time somebody presses it.
//
// `findPython` spawns a candidate once, at startup, and reads its version. It
// wants 3.8 or later, which is what the toolkit's own README asks for. With no
// interpreter this stays null, the pages under /org/:org/raise say so in a
// sentence, the workspace stays readable, editable and downloadable, and the
// other twelve sections of the product do not know the difference.
//
// WHAT IT IS GIVEN, AND WHAT IT IS NEVER GIVEN:
//   · An argv built by `src/domain/seedkit.js` from one declared command, and
//     the absolute path of one organisation's workspace. Nothing a request
//     supplied can become that path — `--dir` is refused as a declared
//     argument and appended by the runner itself.
//   · An almost empty environment. Not this process's: that holds
//     MODEL_API_KEY, EMAIL_SERVER_TOKEN, STORAGE_SECRET and SESSION_SECRET,
//     and not one of the eleven tools has any use for any of them. The single
//     exception is SEC_USER_AGENT, passed only to the investor finder, because
//     SEC EDGAR requires every automated caller to name itself — a name and an
//     address, published on every request, not a credential.
//   · Never the organisation's facts, documents or data room. The Seed
//     workspace is its own directory, and the two halves meet in exactly one
//     place, under a person's hand: /org/:org/raise/figures.
const python = findPython();
const seedkit = python
  ? pythonSeedkitRunner({ command: python.command, version: python.version })
  : null;

// ───────────────────────────────────────────────────────────────────────────

boot({ advisor, translator, payments, emailer, seedkit });
