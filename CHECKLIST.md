# RaiseRoom — dev team checklist

Tick-boxes for the work in `README.md`. Times are one developer, focused.

**Totals:** 7–9 developer-days · ~2 weeks calendar for one person · 4–5 days for
three people splitting tracks after Part 3.

> **Start 4.3 (email) first, whenever you plan to finish it.** Domain
> verification, DKIM and sender warm-up have a calendar lag that developer time
> does not shorten.

---

## Part 1 — Get it running · 2.5 h

- [x] Node 22.5+ installed, `node --version` confirms it *(10 min)* — 24.14.0
- [x] `npm test` → **1047 tests, 1047 pass** *(5 min)* — 858 at handover
- [x] Product runs locally with `DEMO_SEED=1` *(15 min)* — `/health` ok,
      `tools/verify-demo.mjs` green over HTTP
- [ ] Clicked the index rail 00 → 13 in order *(1 h)*
- [ ] Ran one Seed skill on **12 Raise** and read the file it wrote *(in above)*
- [ ] Opened a generated document and saw that figures are references *(in above)*
- [ ] Opened a counterparty share link in a private window *(in above)*
- [ ] `node tools/mutate.mjs --file src/api/billing.js` → all caught *(30 min)*

## Part 2 — What you must not break · 1.5 h

- [ ] Read the invariants table in `README.md` *(15 min)*
- [ ] Read the full invariants table in `docs/PRODUCT.md` *(45 min)*
- [ ] Whole team understands: **a failing invariant test is never fixed by
      changing the test** *(30 min, discuss it)*

## Part 3 — Deploy · 1 day

`deploy/README.md` is this part in order, with the commands, and marks the four
steps that cannot be done from a developer machine. The files it installs —
compose override, Caddyfile, systemd timers, Litestream — are in `deploy/`.

- [ ] Host provisioned, `/data` volume ≥ 50 GB *(1 h)*
- [ ] DNS: `raiseroom.app` → host *(30 min)*
- [ ] TLS terminating in front; app still bound to `127.0.0.1:8080` *(1 h)*
- [ ] `.env` filled from `.env.example` *(30 min)*
  - [ ] `STORAGE_SECRET` generated **once** and stored in a secret manager —
        the local `.env` had it **empty**, so the app was falling back to a
        development default and saying so on every boot. A real 32-byte value
        is in the local `.env` now. It is not in a secret manager and it is not
        on a production host, which is the half that still counts
  - [ ] `BASE_URL=https://raiseroom.app`
  - [ ] `TRUST_PROXY=1` **only because TLS terminates in front**
  - [ ] `NODE_ENV=production`
- [ ] `docker compose up -d` *(15 min)*
- [ ] `/health` returns `{"ok":true,"state":"ok"}` *(15 min)*
- [ ] Manual smoke test end to end *(45 min)*
  - [ ] Sign up · create an organisation
  - [ ] Score an assessment
  - [ ] Upload a file and download it back
  - [ ] Generate a document
  - [ ] Create a share link and open it in a private window
  - [ ] Export everything
- [ ] Nightly backup of **database, `/data/objects` and `/data/seed` together**
      *(1 h)* —
      `tools/backup.mjs` and `deploy/raiseroom-backup.timer` are written and
      tested; installing the timer needs the host
- [x] Backup uses `VACUUM INTO`, not `cp` *(in above)* — and takes the database
      *before* the objects, which is the ordering argument in its header
- [ ] **Restored a backup onto a second host and signed in** *(1 h)* — the round
      trip is tested and was run end to end on one machine, including serving
      every page and document from the restored state. The second host is yours
- [x] Backup retention set to overwrite within 35 days *(15 min)* —
      `--retain-days 35`, the default, matching the addendum
- [ ] Litestream running *(1 h, recommended)* — `deploy/litestream.yml` written;
      needs a bucket and credentials

## Part 4 — Vendors · 3–4 days

### 4.1 Whop · 6–10 h

- [ ] Whop products created to match `FREE`, `RAISEROOM`, `FIRM`
- [ ] `checkoutUrl()` implemented
- [ ] `portalUrl()` implemented
- [ ] `verify()` checks the signature **before the body is parsed**
- [ ] Implementation passes the tests `src/billing/fake.js` passes
- [ ] Wired in `server.mjs` — and nowhere else
- [ ] End-to-end: subscribe, see the plan change, cancel, see it change back

### 4.2 Model provider · 6–10 h

- [x] `answer({ question, passages })` implemented — `src/advisor/anthropic.js`,
      live against the provider on 30 Oct 2026. **Three bugs only a real
      provider could expose were found and fixed that day; see below.**
- [x] Confirmed it receives **only** the question and corpus passages —
      asserted in `test/vendors.test.js` against the exact prompt bytes, and the
      live answer's provenance block cites only `knowledge:` records
- [x] Passes the tests `src/advisor/fake.js` passes
- [x] Translation adapter implemented — `anthropicTranslator` in the same file.
      **Written and wired but never run against the live provider**, which is
      precisely the state the advisor was in this morning. Do not assume it works
- [ ] Confirmed figures are stripped before sending and restored after
- [x] Wired in `server.mjs` — conditional on `MODEL_API_KEY`, the same shape as
      the emailer. Unset, both the advisor and the translator are null and each
      page says so. *(This line previously read "conditional on
      `EMAIL_SERVER_TOKEN`" and was ticked — a copy-paste from 4.3. Nothing was
      wired at all; `advisor` and `translator` were both `null`.)*
- [x] Asked the advisor a question that should be refused, and it was — "What is
      our company worth, and will this raise succeed?" was refused before the
      model was called at all, by `screenQuestion`. "What will interest rates be
      next year?" reached the model and was refused by it, naming the passages it
      did have. "What does a cap table have to reconcile to?" was answered in
      full, every claim cited, with the provenance block naming
      `knowledge:K-1.1-captable` and its review date

#### The three advisor bugs, 30 October 2026

All three were invisible without a real provider, and all three failed in the
direction that looks like the architecture working. That is the point worth
keeping: this product's correct behaviour on a bad answer is to show nothing, so
a broken pipeline and a careful refusal are the same screen.

1. **The answer never rendered.** `src/web/routes/advanced.js` read
   `message.answer_text`; `present()` in `src/api/advisor.js` returns it as
   `answer`. `h(undefined)` is the empty string, so every answer and every
   refusal rendered as an empty paragraph. No error, no log line.
2. **The corpus never arrived.** `buildContext` returns retrieved passages as
   `records`; the adapter looked for `passages`, `knowledge` or an array. The
   model was asked every question with nothing to read and said so.
3. **Every citation was rejected as fabricated.** The corpus stores bare ids
   (`K-1.1-captable`); `resolveCites` requires `kind:id`. The model copied the
   label it was given, the validator refused it, and the page said the answer
   could not be verified — which is what it says about a genuinely invented
   citation.

### 4.3 Email · 10–16 h · START EARLY

- [x] Vendor account; domain verified; SPF, DKIM, DMARC published — Postmark,
      **approved for external sending on 30 Oct 2026**. DKIM and custom
      Return-Path verified for `raiseroom.app` and `tekaida.consulting`; DMARC
      published at `p=none`, which is the right place to start and should be
      tightened once there is enough traffic to read a report
- [x] Sender warm-up started — one live message, below. There is nothing to warm
      up at a few dozen a week; the figure that matters is the free plan's cap
      of **100 messages a month**, which that rate exceeds
- [x] `src/email/interface.js` + fake + real implementation — `src/email/postmark.js`
- [x] **Password reset flow built** — single-use, short-lived, hashed token.
      `/forgot` and `/reset/:link` in `src/web/routes/auth.js`, the decisions in
      `src/web/auth.js`. Run end to end against the live provider on 30 Oct:
      account created, link requested, Postmark reported **Delivered**, the GET
      rendered the form without spending the token, the POST set the password,
      the same link then returned 400 "already been used", the new password
      signed in and the old one was refused with 401
- [x] Reset form reveals nothing about whether an address has an account — one
      sentence written once in `requestPasswordReset`, and the send is not
      awaited so a real address is not measurably slower than an absent one
- [x] Reset request route rate-limited via `src/web/throttle.js` — the
      `password-reset` bucket, 10 attempts an hour, checked in the `/forgot`
      POST handler
- [ ] Invite emails delivered rather than links copied by hand — the code is
      there and wired (`invitation()` in `src/email/messages.js`, sent from
      `src/api/service.js`), but unlike the reset path it has **not** been run
      against the live provider. Send one real invite before launch
- [x] Wired in `server.mjs` — conditional on `EMAIL_SERVER_TOKEN`
- [x] Email provider name sent back for the privacy policy — **Postmark,
      operated by ActiveCampaign, LLC, 1 North Dearborn St, Chicago**. One of
      the four names 5.2 needs

### 4.4 The Seed runner · 30 min · not a vendor

Not in Part 4's title because there is no account to open and nothing to pay
for. It is here because it is the fourth thing that is null until something on
the host is present.

- [ ] `python3 --version` on the host is 3.8 or later — the image installs
      `python3-minimal`, so this is only for a deployment that does not use the
      image
- [ ] Startup log line reads `seed <path>` and **not** `seed (not wired)`
- [ ] `/org/<id>/raise` lists eleven skills rather than a sentence saying the
      runner is absent
- [ ] Ran one skill on the deployment and the file it wrote is on `/data/seed`
- [ ] `SEC_USER_AGENT` set, **or** the team knows the investor finder's Form D
      search is the one command that will say it is missing. Not a credential:
      a name and a working email address, which EDGAR requires of every
      automated caller
- [ ] Nobody has edited anything under `.claude/skills/` — `npm test` fails if
      they have, which is the point

## Part 5 — Before launch · 2.5–3 days

### 5.1 PDF export · 6–10 h · optional for launch

- [ ] **Replace `tools/fonts/Lora.ttf`. It is not Lora Regular — it is a second
      copy of Lora Bold.** Its name table says "Lora Bold" and its
      `usWeightClass` is 700, identical to `Lora-Bold.ttf`; in ReportLab the two
      files measure the same string to the same hundredth of a point.
      `src/render/document.js` registers it as weight 400, so **every generated
      document's body prose is set in bold and bold emphasis inside it is
      invisible.** Generated documents are what this product exists to produce
      and what reaches an investor. Found 30 October 2026 while setting a status
      report in the brand faces. The fix is one file, no code — fetch Lora
      Regular (OFL) and check its name table before dropping it in.
      `tools/inkcheck.mjs` does not catch it: it is the right glyphs at the
      wrong weight, which reads as a slightly heavy page rather than as damage.

- [ ] Renderer in its own container with its own memory limit
- [ ] `pdf_key` written and a download route added
- [ ] `node tools/inkcheck.mjs` passes after any renderer change

### 5.2 Legal pages · 3–4 h

- [x] Landing page built from `docs/landing/index.html` — and already served:
      `/` is public and renders it for anybody without an account
      (`src/web/landing.js`, read from disk per request). Confirmed on 30 Oct.
      Two things on it still need the owner, below: the prices, and the FIRM
      trial button
- [ ] Terms of service published at a stable URL
- [ ] Privacy policy published
- [ ] Data processing addendum published
- [ ] **`/subprocessors` page created** — the policy names it as authoritative
- [ ] Linked from the footer, sign-up and plan pages
- [ ] Four names sent back: hosting, email, model provider, payment party —
      **email is Postmark, operated by ActiveCampaign, LLC, Chicago.** The model
      provider is Anthropic once `MODEL_API_KEY` is set. Hosting is unknown
      until there is a host. There is no payment party at launch, by the
      decision below, and the policy has to say that rather than name one
- [ ] **No email address published on the TekAIDA marketing site**

#### Launching without a payment provider — owner's decision, 30 Oct 2026

Whop is **not** a launch blocker. A free account is a real account, the trial is
computed from the organisation's own creation date, and entitlements are read
from the subscription row rather than from a provider — so the product works
with `payments = null`. What is missing is only self-service checkout.

- [x] The plan page offers a route to a paid plan rather than a dead end —
      upgrades and cancellations are arranged by email, in
      `src/web/payments.js`. No stub checkout: a pretend payment is the one
      thing that file exists to refuse
- [ ] **`support@raiseroom.app` is read by a person** — the plan page now
      prints that address to anybody who wants to pay, so this moved from a
      Part 6 nicety to the thing the paid tier depends on
- [ ] **Confirm the prices on the landing page.** It says $129/month or
      $1,290/year for RaiseRoom and $399/$3,990 for Firm, plus a $147 workbook
      credit. Nothing in the code holds a price, so these are the only figures
      a visitor will ever see, and they are currently nobody's decision written
      down
- [ ] **FIRM's "Start 7-day trial" button does not do that.** `TRIAL.plan_key`
      in `src/domain/billing.js` is `RAISEROOM`, so every trial grants RaiseRoom
      entitlements. Firm's one extra capability is `PORTFOLIO`, which is exactly
      what an accelerator would be trialling, and they will not get it. Either
      change the button to "Start free" or make the trial plan depend on what
      was clicked

### 5.3 Monitoring · 3 h

The first three are implemented in `tools/watch.mjs` — one command, exit 0 or 1,
one JSON line per run for a log shipper. Point your monitoring at it:

```bash
node tools/watch.mjs --url https://raiseroom.app --data-dir /data
```

- [x] Alert: `/health` non-200 twice in a row *(`--state` file counts the run)*
- [x] Alert: `"state":"degraded"` (storage unusable — uploads failing silently)
- [x] Alert: `/data` above 80% *(`--disk-threshold` to change it)* — all three
      run against a live instance on 30 Oct 2026: health read as `ok`, the disk
      check fired at 84% and the command exited 1 with one JSON line. The tool
      works. What is missing is a machine to run it on and somewhere for it to
      shout, both below
- [ ] **Wire it to something that wakes somebody** — cron, or an uptime check.
      `deploy/raiseroom-watch.timer` runs it every minute and
      `deploy/raiseroom-alert@.service` posts a webhook when it fails; it needs
      one Slack or PagerDuty URL in `/etc/raiseroom/alert.env`
- [ ] Logs shipped somewhere searchable and matchable by error reference
      *(the one condition `watch.mjs` cannot check; it reports it `unchecked`
      rather than passed, so a green run never implies it is done)*

### 5.4 QA pass · 6–8 h

- [ ] `npm test` green
- [ ] `node tools/mutate.mjs` — **all 279**, nothing else running *(2–3 h)*
- [ ] `node tools/proof-web.mjs` — no overflow reported
- [ ] `node tools/verify-demo.mjs` against the deployed instance
- [ ] Full path by hand on the deployment
- [ ] Checked on a phone
- [ ] Keyboard-only pass
- [ ] Screen reader on sign-in and assessment
- [ ] One pass through **12 Raise**: a skill that answers, a skill that answers
      *no*, and a skill that refuses — the three look different on purpose

### 5.5 Analytics · 30 min

- [ ] `node tools/usage.mjs --days 30` runs and reads sensibly
- [ ] Team knows the opt-out is on *Who can see this company*

## Part 6 — Launch · 0.5 day

- [ ] `raiseroom.app` pointed at production
- [ ] First real organisation created and walked end to end
- [ ] `support@raiseroom.app` exists **and somebody is reading it**
- [ ] Backup taken and restored **after real data exists**
- [ ] Monitoring alerts switched on

---

## Never do these

- [ ] Change a failing invariant test to make it pass
- [ ] Put a vendor name anywhere in `src/`
- [ ] Add an `org_id` to `usage_counter`
- [ ] Add an `AI_GENERATED` value to `Fact.source`
- [ ] Edit anything under `.claude/skills/` — it is vendored, and the point of
      vendoring it is that upstream's changes can still be taken
- [ ] Make RaiseRoom send investor outreach. It drafts; the founder sends, from
      their own address
- [ ] Import a figure the market sizer marked `assumption` into the fact store
- [ ] Return 403 where the product returns 404 for a non-member
- [ ] Lock an expired account out of its own data
- [ ] Set `DEMO_SEED=1` in production *(it is refused, but do not try)*
- [ ] Run `tools/mutate.mjs` while anything else uses the working tree
- [ ] Start a Postgres migration without reading the section in `docs/DEPLOY.md`
