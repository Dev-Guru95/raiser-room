# Deploying RaiseRoom

Written for the developer who will run this, not for the person who wrote it.
Everything here is either a command you can run or a decision with its
consequences stated.

---

## The short version

```bash
cp .env.example .env
# fill in STORAGE_SECRET: openssl rand -hex 32
docker compose up -d
curl -s localhost:8080/health
```

That is a working deployment with no advisor, no translation and no checkout.
Every other capability works. Those three say so on their own pages, in a
sentence, rather than as a broken button — so the product can be evaluated
before any vendor account exists.

The Seed skills on **12 Raise** are the one capability that is not a vendor and
still has to be present on the host: they need a Python 3 interpreter. The image
installs one, so with `docker compose up -d` they work immediately. Run the
product outside the image without Python and that section says so in a sentence
too, and nothing else changes.

---

## What has to be true before it serves real customers

| | Why it matters |
|---|---|
| `STORAGE_SECRET` set and kept | Signs every upload and download link. Changing it invalidates every link currently in flight, including ones counterparties are holding. Generate once, store in your secret manager, do not rotate casually. |
| `BASE_URL` set | Share links and account email need absolute URLs. Without it links are relative, which works in a browser and does not work in an email. |
| TLS in front, `TRUST_PROXY=1` | The session cookie is marked `Secure` in production, so without TLS nobody can sign in. See the proxy note below — the flag is not cosmetic. |
| `/data` on a real volume with backups | It holds the database, every uploaded file, and every raise workspace. |
| `NODE_ENV=production` | Turns on the `Secure` cookie flag and HSTS, and refuses to load the worked example. |

### The proxy flag, specifically

`TRUST_PROXY=1` tells the application to read the client address from
`X-Forwarded-For` for rate limiting.

Set it **if and only if** something is terminating TLS in front of the process.

* With a proxy and the flag off: every visitor shares one bucket — the proxy's
  address — and the first twenty sign-in attempts of the day lock everybody out.
* Without a proxy and the flag on: anybody can send that header, so an attacker
  picks their own bucket and the rate limit is decoration.

There is no way to detect this at runtime. A request carrying that header looks
identical whether your load balancer wrote it or the caller did.

---

## The five things that are not wired

All five are in `server.mjs`, at the top, each with its contract written beside
it. That is the only file to edit. Do not scatter vendor names through `src/`.

The first four are vendors: an account to open and a key to paste. The fifth,
the Seed runner, is neither — it is found on the host rather than configured.
Any of them left null costs you that one capability, said in a sentence on the
pages that use it, and nothing else.

### 1. A model provider — for the advisor and machine-drafted translations

Contract: `src/advisor/interface.js`. An implementation is an object with
`answer({ question, passages }) → { text }`.

What the caller already guarantees, so you do not have to:

* The question has been screened. One asking for a benchmark, a valuation or an
  introduction never reaches your code.
* The passages are the only material it may use. They come from the corpus in
  `src/knowledge/`, which is in git and versioned — not a prompt, not a table.
* The answer is validated after it returns against those passages, and an
  unsupported claim is rejected and retried once. A confident model cannot talk
  its way past that.

**What it must never receive:** the organisation's facts, documents or data
room. The privacy policy says a model provider is sent only the question text
and the corpus passages. That is a published commitment, not a preference.

`src/advisor/fake.js` is a deterministic implementation including every way a
model gets this wrong. Run your implementation against the same tests.

### 2. A translation provider

Contract: `src/translate/interface.js`.

The rule that matters is already enforced in `src/api/localisation.js`: every
figure is stripped from a passage before it is sent and put back after it
returns, and a translation that comes back containing a number is rejected. You
do not implement that and you must not work around it. It is why the privacy
policy can say a translation provider never holds a figure from a customer's
accounts.

### 3. Whop — checkout and the webhook

Contract: `src/billing/interface.js`. Four things:

* `checkoutUrl({ planKey, term, orgId })`
* `portalUrl({ providerRef })` — without it the plan page says cancellation is
  not available here, rather than linking to nothing.
* `verify({ rawBody, signature, headers })` — checked **before the body is
  parsed**. An unverified webhook is a way for anybody to grant themselves a
  plan.
* The plan mapping. The product's keys are `FREE`, `RAISEROOM`, `FIRM`; Whop's
  product ids are its own, and the mapping belongs in your implementation.

The webhook endpoint exists and is tested against a fake provider, including
replay and out-of-order delivery. What is missing is the signature check against
a real one.

### 4. An email provider

The adapter is written and wired. Set `EMAIL_SERVER_TOKEN` and `EMAIL_FROM` in
`.env` and the product sends password-reset links; leave the token unset and the
emailer stays null, which the reset page says plainly rather than accepting a
request it cannot act on.

Two things still have to happen at the provider, and neither is code:

* **Verify the sender.** `EMAIL_FROM` must be a confirmed sender signature, or
  an address at a domain whose DKIM and Return-Path records are published.
  Until then every send is refused — the adapter reports that as
  `sender_unverified` and names the address, so it is not mistaken for a bad
  recipient.
* **Publish SPF, DKIM and DMARC** for `raiseroom.app`. Mail sent before these
  exist is mail that arrives in a spam folder, and reputation is slow to repair.

The privacy policy names an email provider as a sub-processor — fill in the
name.

### 5. The Seed runner — not a vendor, and detected rather than configured

The eleven skills behind **12 Raise** are Python programs, vendored unchanged
from `Jakeschincariol/seed-skill` and living in `.claude/skills/`. The fifth
socket in `server.mjs` is the only one that is **found** rather than set: there
is no key to paste, so `findPython()` probes for an interpreter at boot and the
socket is null if there is not one.

You can read which happened from the startup log. The workspace path is always
printed; the interpreter is named after it only when one was found:

```
  seed      /data/seed — python3 3.11       ← the skills run
  seed      /data/seed                        ← they do not
  not wired the Seed runner (no Python on this host, …)
```

Either way the workspace is readable: files already in it still list and
download. It is running a skill that needs the interpreter.

Three things to know:

* **The image has it.** `python3-minimal`, one apt layer, about 20 MB. Nothing
  to pip install — the eleven tools import only the standard library, which is
  the reason this product still has zero npm dependencies and no wheel to build.
  Take the apt layer out and you have the old image back.
* **`SEED_DIR`, default `/data/seed`.** One directory per organisation. A
  deployment on more than one box needs it **shared between them**, because a
  founder whose workspace is on the other machine finds an empty one — see the
  note under Postgres, which is the same conversation.
* **`SEC_USER_AGENT`, optional and not a credential.** A name and a working
  email address, which EDGAR requires of every automated caller. It reaches
  only the investor finder's Form D search; the other ten skills never see it,
  and nor does any other part of the application. Unset, that one command says
  what is missing. For a deployment serving several companies the better answer
  is for each founder to set `sec_user_agent` in their own workspace's
  `config.json`, so the address that reaches the SEC is theirs.

**What never leaves this product.** The Closer drafts investor email and
RaiseRoom will not send it. That is deliberate and tested: outreach has to leave
from the founder's own address, and the privacy policy says the email provider
never holds a counterparty's name. Approving a batch marks the drafts approved
and hands them back; a test asserts the emailer is handed in and left untouched.
Do not wire sending here.

**What the tools talk to.** Public endpoints only, and only when a founder runs
the command: the App Store search and review feeds, and SEC EDGAR. Each is
documented in `.claude/skills/README.md`. No API keys, no paid services, and
nothing from `.env` reaches a child process — `src/seedkit/python.js` strips
every withheld and secret-looking variable before the interpreter starts, and a
test plants a credential in the environment to prove it.

---

## Backups

The whole of a customer's state is `/data`. Three things matter, and the first
two must be backed up **together and consistently**.

**Use the command.** `tools/backup.mjs` does the database and the objects in the
order that makes the gap between them harmless, takes the raise workspaces last,
verifies the snapshot it just took, and enforces the 35-day retention the
addendum promises. `tools/restore.mjs` puts one back and
refuses to overwrite a database that is already there. `deploy/README.md`
installs the nightly timer; `test/backup.test.js` is why they can be trusted.

```bash
docker compose exec -T app node tools/backup.mjs \
  --data-dir /data --dest /backups --retain-days 35

node tools/restore.mjs --from <a set> --data-dir /srv/raiseroom/data --dry-run
```

By hand, if you ever need to do it without them:

```bash
# database — use the SQLite backup API, never cp a live database file
docker compose exec app node -e "
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(process.env.DATABASE_FILE);
  db.exec(\"VACUUM INTO '/data/backup.db'\");
  db.close();
"
# then ship /data/backup.db, /data/objects and /data/seed off the box
```

Copying a live SQLite file with `cp` can capture a torn write. `VACUUM INTO`
cannot. `/data/seed` is ordinary files and `cp` is fine for it — nothing in the
database points into it, so there is no ordering to get wrong. It is still
worth having: a company's model, plan, deck, investor list and conversation
history live nowhere else.

**Test the restore.** The privacy policy says backups are tested; that sentence
is only true if somebody does it.

Retention: the data processing addendum says encrypted backups are overwritten
within 35 days. Configure that, because it is a contractual commitment.

---

## Scheduled jobs

One, and it is optional:

```bash
docker compose exec app node tools/usage.mjs --prune
```

Usage counters older than 24 months are deleted. The application already does
this once per process as a safety net, so a process that restarts occasionally
needs no cron at all. Add it if you have long-lived processes.

To read the analytics:

```bash
docker compose exec app node tools/usage.mjs --days 30
docker compose exec app node tools/usage.mjs --days 90 --json
```

There is deliberately no page for this in the product. See
`src/api/usage.js` for why.

---

## Postgres — read this before planning it

**Short answer: do not, yet. Ship on SQLite.**

The repository says a Postgres adapter replaces `src/db/sqlite.js` and nothing
else. That is true of the *SQL*, and it is the reason every query in the product
goes through a small adapter interface — `insert`, `get`, `find`, `findOne`,
`update`, `remove`, `count`, `range`, `ping`, `tables`, `columns` — with no raw
SQL anywhere above it, and a test that fails if a column is named with a word
either dialect reserves.

It is not true of the *shape*. `node:sqlite` is synchronous. There is no
production-grade synchronous Postgres client for Node, and there will not be
one. So a Postgres adapter makes every database call return a promise, which
makes:

* 443 call sites await,
* 161 synchronous service functions async,
* every route that calls them async,
* every one of 1047 tests that calls them async.

That is a week of mechanical work with a long tail of subtle bugs, and it also
adds the product's first runtime dependency. It should be planned as a project,
with that cost stated, and not started because somebody assumed "swap the
adapter" meant an afternoon.

### What actually forces the move

Not traffic. One Node process on a modest box serves this product's workload
comfortably; the expensive operation is generating a document, which is
CPU-bound and unaffected by the database.

Two things force it, and you will know when:

1. **More than one application instance.** SQLite is a file; two processes
   writing it over a network filesystem corrupt it. The rate limiter is also
   per process, so two instances give an attacker twice the budget.
2. **Point-in-time restore.** If "restore to last night" is not good enough.

Moving to Postgres does not on its own make a second instance safe, because the
raise workspaces are files: `SEED_DIR` has to be shared storage, or a founder
served by the other box finds an empty workspace. Said here rather than left to
be discovered, since the two changes get planned together and only one of them
is obvious.

### What to do instead, for now

* For (2), run [Litestream](https://litestream.io) against the database file.
  It streams the write-ahead log to object storage and gives point-in-time
  restore without changing a line of code. This removes the commoner of the two
  reasons to move.
* For (1), scale the box before scaling the count.

### When you do it

* The adapter interface is the whole contract. Implement those eleven methods
  and nothing else; if you find yourself wanting a twelfth, add it to the
  interface rather than reaching past it.
* `db/schema.sql` is already portable — deliberately TEXT/INTEGER/REAL
  throughout, no reserved words, every identifier quoted.
* Convert bottom-up: adapter, then `src/api/`, then `src/web/`, then tests. The
  suite is the thing that makes this survivable; run it after every file.
* `tools/mutate.mjs` is the final check, not a background process. It rewrites
  source files in place, so nothing else can be running against the tree.

---

## Things not to break

These are enforced by tests. If a test in this list fails, the fix is not to
change the test.

| Invariant | Where |
|---|---|
| A non-member gets 404, never 403. 403 would confirm a company exists, and some are in confidential processes. | `src/domain/access.js` |
| `Fact.source` has no `AI_GENERATED` value and never will. The advisor cannot originate a number. | `src/domain/facts.js` |
| No code path reads across organisations. No aggregate, no benchmark, no cohort. | `src/api/portfolio.js` |
| An expired account is read-only with a full export, never locked out. | `src/api/billing.js` |
| Usage counters carry no organisation, no person, and nothing finer than a day. | `src/domain/usage.js` |
| Every generated page of a seeded organisation carries the illustrative notice, verbatim. | `src/domain/illustrative.js` |
| Guidance lives in git, never in a prompt and never in a table. | `src/knowledge/` |
| A document is only recorded as uploaded once its bytes are stored. | `src/web/routes/work.js` |

---

## Operating notes

* **Shutdown.** The process handles `SIGTERM`, stops accepting connections and
  lets requests in flight finish. Do not wrap it in a process manager that kills
  on the first signal — a request in flight may be halfway through a write.
* **Logs.** Unhandled failures print a reference the error page also shows, so a
  customer quoting "Reference a1b2c3d4" can be matched to a stack trace.
* **The worked example.** `DEMO_SEED=1` is refused outright when
  `NODE_ENV=production`. To demonstrate, load it from inside the product into an
  empty organisation.
* **Fonts.** Served by the application, never from a CDN. A font request to a
  third party tells that third party who is reading a diligence file and when.
  That is why `tools/fonts` is copied into the image and why the build fails if
  it is empty.
