# The Seed skill toolkit, vendored

Eleven skills that take a company from competitor research to a funded round,
and then to the monthly update afterwards. Copied here verbatim from
[`Jakeschincariol/seed-skill`](https://github.com/Jakeschincariol/seed-skill),
MIT, by Jake Schincariol. `LICENSE-seed-skill` is that project's licence; it
stays with the files.

**Verbatim is the point.** Nothing in these eleven folders has been edited. The
`SKILL.md` instructions and the Python tools are upstream's, so an upstream fix
is a `git diff` away rather than a merge, and the behaviour a reader finds
documented upstream is the behaviour here. Everything RaiseRoom adds around
them lives outside this directory:

| | |
|---|---|
| `src/domain/seedkit.js` | the eleven declared as data — order, inputs, outputs, safety rules. Pure. |
| `src/seedkit/interface.js` | the runner contract: how a tool gets executed. |
| `src/seedkit/python.js` | the implementation that runs them. Imported only by `server.mjs`. |
| `src/seedkit/workspace.js` | the per-organisation `seed/` directory on disk. |
| `src/api/seedkit.js` | the service surface, under the same authorisation as everything else. |
| `src/web/routes/seedkit.js` | the pages, at `/org/:org/raise`. |

## Two ways to use them

**In Claude Code, as skills.** They work here as they do upstream — this is
`.claude/skills/`, which is where Claude Code looks. Say "find my competitors'
weak points" or `/seed-scout` and the skill runs, reading and writing a `seed/`
folder at the root of this repository.

**In the product, as pages.** `/org/:org/raise` runs the same tools against a
`seed/` workspace that belongs to one organisation, so one account's raise
cannot read another's. That path needs Python 3.8 or later on the host; without
it every page says so in a sentence and nothing else in the product changes.

## What the tools talk to

Nothing paid, and nothing that needs an account:

* **`seed-scout`** reads the App Store's own public search and review feeds.
* **`seed-investors`** reads SEC EDGAR full-text search and Form D filings.
  EDGAR requires every automated caller to identify itself, so it needs
  `SEC_USER_AGENT` (`"Your Name you@example.com"`) or `sec_user_agent` in the
  workspace's `config.json`. Unset, that one skill says so and the other ten
  are unaffected.
* **Everything else** is arithmetic and templating against the files in the
  workspace. No network at all.

The RaiseRoom advisor's model key is not used by any of them, and no skill is
sent the organisation's facts, documents or data room.

## The one thing to know about sending

`seed-closer` drafts investor emails and never sends them. It writes RFC 5322
`.eml` files into the workspace, and a draft becomes an email only when somebody
approves that specific batch on the page. The cap is 20 new emails a day, every
draft carries an opt-out line, and a reply of "no", an opt-out or a bounce ends
that thread for good. Those rules are upstream's; `src/domain/seedkit.js`
re-states them as code so the product enforces them rather than trusting the
drafting step, and `src/api/seedkit.js` writes an audit row for every approval.
