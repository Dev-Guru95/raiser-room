/**
 * The raise: the eleven Seed skills, the workspace they share, and the two
 * places their output leaves this section.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHY THIS IS ONE SECTION AND NOT ELEVEN
 *
 * The toolkit is eleven skills and the index rail already has twelve entries.
 * Thirteen more would turn the one page a returning user finds things on into a
 * page they scroll. So the rail gains one entry, `Raise`, and the eleven live
 * inside it in the order a raise actually happens — which is also the order
 * their files depend on each other, so the grouping is load-bearing rather than
 * decorative: a skill that cannot run yet says which file it is waiting for and
 * links to the skill that writes it.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * THE THREE THINGS EVERY PAGE HERE HAS TO KEEP SAYING
 *
 * 1. **Where a figure came from.** Every file in the workspace is labelled with
 *    what kind of claim it holds — sourced, measured, computed, stated, drafted
 *    — from the table in `src/domain/seedkit.js`. A product whose whole claim
 *    is provenance cannot grow a section where a guess and a measurement look
 *    the same, and these eleven tools produce both.
 *
 * 2. **That nothing has been sent.** The Closer writes emails. It is the only
 *    part of this product that can end with a message in a stranger's inbox,
 *    and it cannot do it from here at all. The outreach page says so at the
 *    top, not in a footnote.
 *
 * 3. **That a tool's own words are a tool's own words.** When a skill refuses —
 *    a SOM larger than its SAM, a source of "industry reports", a batch id that
 *    no longer matches — the page prints what the tool wrote. Those messages
 *    were written to be read by a person, and replacing them with "something
 *    went wrong" would throw away the most useful sentence on the screen. The
 *    same decision `refusal()` in `html.js` makes for this product's own
 *    refusals.
 */

import * as seedkit from '../../api/seedkit.js';
import { SEED_SKILLS, skillByKey, commandOf, OUTREACH_RULES } from '../../domain/seedkit.js';
import { shell, attempt } from './shell.js';
import {
  page, section, record, table, form, field, select, textarea, emptyState, banner,
  h, action, csrfField, pill, ref, figure,
} from '../html.js';

/** How many bytes to read back for a preview. */
const PREVIEW = 512 * 1024;

/** "a", "a and b", "a, b and c" — the list a person would say out loud. */
const andList = (parts) => (parts.length < 2
  ? (parts[0] ?? '')
  : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/**
 * Why a skill cannot run yet, said in steps rather than in file names.
 *
 * This used to read "Waiting for competitors.json — Competitor Scout writes
 * it, model.json — Financial Modeler writes it, …" for five files, which is
 * accurate, unreadable, and asks a founder to care about a filename to find
 * out what to click. What they need is the name of the earlier step, which is
 * also a link to it.
 *
 * The file names have not gone anywhere: the skill's own page lists every
 * input in a table with what it holds and whether it is there, and the
 * workspace table on this page lists every file. They are just not what a
 * blocked card leads with.
 *
 * Two of the eleven feed themselves — the modeller's assumptions and the
 * update's metrics — and for those the step to name is their own first
 * button, not a link back to the card you are already reading.
 */
function waitingNote(skill, orgId) {
  if (!skill.blockedBy?.length) return '';

  const writers = [];
  const orphans = [];
  const seen = new Set();
  let own = null;

  for (const file of skill.blockedBy) {
    const writer = SEED_SKILLS.find((x) => x.writes.includes(file));
    if (!writer) {
      // No skill produces it. Nothing in the catalogue is in this state, and a
      // file name is the only honest thing to say if one ever is.
      if (!seen.has(file)) { seen.add(file); orphans.push(ref(file)); }
      continue;
    }
    if (writer.key === skill.key) { own = writer.commands[0]; continue; }
    if (seen.has(writer.key)) continue;
    seen.add(writer.key);
    writers.push(writer);
  }

  // In the order they appear on this page, not the order the inputs happen to
  // be declared in. "Run Market Sizer, Competitor Scout and Financial Modeler"
  // sends a reader up and down the page for no reason; 01, 02, 03 does not.
  writers.sort((a, b) => SEED_SKILLS.indexOf(a) - SEED_SKILLS.indexOf(b));

  const parts = writers
    .map((w) => `<a href="/org/${orgId}/raise/skill/${h(w.key)}">${h(w.title)}</a>`)
    .concat(orphans);

  if (own) {
    parts.push(`its own <a href="/org/${orgId}/raise/skill/${h(skill.key)}`
      + `#c-${h(own.name)}">${h(own.does)}</a>`);
  }

  // "Run A, B and C first." The pill it sits beside already says Waiting, so
  // the sentence does not say it again — it says what to do about it. Returned
  // as a sentence rather than a paragraph, because the card puts it inside the
  // badge's own line.
  return `Run ${andList(parts)} first.`;
}

/**
 * What kind of claim a file holds, in a word and a tone.
 *
 * The tones are the ones the rest of the product already uses, and they are
 * assigned by how much a counterparty could lean on the figure — not by how
 * good the news is. `drafted` is neutral rather than bad: a draft is a draft,
 * and the warning tone belongs to the one case where something *looks* like a
 * fact and is not.
 */
const EVIDENCE = {
  sourced: ['Sourced', 'good'],
  measured: ['Measured', 'good'],
  computed: ['Computed from your inputs', 'neutral'],
  stated: ['What you told it', 'warn'],
  drafted: ['A draft', 'neutral'],
  partly_assumed: ['Partly assumed', 'warn'],
};

const evidencePill = (key) => {
  const [label, tone] = EVIDENCE[key] ?? [];
  return label ? pill(label, tone) : '';
};

const bytes = (n) => {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};

/**
 * A banner naming what is not configured, when something is not.
 *
 * The same shape the advisor page and the plan page use: the state is on the
 * page, in a sentence, rather than being a button that fails when pressed.
 */
const unavailable = (availability) => (availability?.available
  ? ''
  : banner({
    tone: 'warn',
    says: availability?.says ?? 'The Seed skills are not available on this deployment.',
    detail: availability?.why === 'no_runner'
      ? 'The eleven skills are vendored at .claude/skills and are unchanged; what is missing is an '
        + 'interpreter to run them with. Everything else in RaiseRoom is unaffected.'
      : null,
  }));

/** One control, from one declared argument. */
function controlFor(a) {
  const common = { name: a.name, label: a.label, hint: a.hint ?? null };

  if (a.kind === 'flag') {
    return field({ ...common, type: 'checkbox', value: '1' });
  }
  if (a.kind === 'choice') {
    return select({
      ...common,
      // A blank first option, because every choice argument here is optional
      // and each tool has its own default. Pre-selecting one would be this
      // product choosing a default the tool already has an opinion about.
      options: [{ value: '', label: '—' }, ...a.options.map((o) => ({ value: o, label: o }))],
    });
  }
  if (a.repeat) {
    return textarea({ ...common, rows: 4 });
  }
  const type = { date: 'date', colour: 'color', count: 'number', url: 'text' }[a.kind] ?? 'text';
  return field({ ...common, type, required: a.required === true });
}

/** A skill's one-line status, for a list. */
function skillState(s) {
  if (s.done) return ['done', pill('Done', 'good')];
  if (!s.ready) return ['blocked', pill('Waiting', 'warn')];
  return ['attention', pill('Ready', 'neutral')];
}

export const seedkitRoutes = [
  // ────────────────────────────────────────────────────────── the workspace ──
  {
    path: '/org/:org/raise', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const r = attempt(s, () => seedkit.overview(req.ctx, s.org.id).body);
      if (!r.ok) return r.response;
      const o = r.value;

      const stages = o.stages.map((stage) => section({
        title: `${stage.label}`,
        note: stage.says,
        body: stage.skills.map((skill) => {
          const [state, badge] = skillState(skill);
          const waiting = waitingNote(skill, s.org.id);
          const wrote = skill.wrote?.length
            ? `<p class="note">Wrote ${skill.wrote.map((f) => ref(f)).join(', ')}.</p>`
            : '';
          return record({
            title: `${skill.n} · ${skill.title}`,
            meta: skill.network ? `reads ${skill.network}` : 'no network',
            href: `/org/${s.org.id}/raise/skill/${h(skill.key)}`,
            state,
            // On a blocked card the badge is followed by what to do about it,
            // and the description comes after. It was the other way round: the
            // one line a blocked reader needs was the quietest thing on the
            // card, under a description they cannot act on yet, and the badge
            // ran straight into that description — "Waiting The nine sections,
            // with the market…" is not a sentence anybody can parse.
            body: (waiting
              ? `<p>${badge} ${waiting}</p><p class="note">${h(skill.says)}</p>`
              : `<p>${badge} ${h(skill.says)}</p>`) + wrote
              + (skill.sends
                ? '<p class="note">Writes emails as files. Nothing is sent from RaiseRoom — see '
                  + `<a href="/org/${s.org.id}/raise/outreach">the outreach page</a>.</p>`
                : ''),
          });
        }).join(''),
      })).join('');

      const files = o.files.length
        ? table({
          caption: 'The workspace',
          columns: [
            { key: 'name', label: 'File', raw: true },
            { key: 'what', label: 'What it holds' },
            { key: 'kind', label: 'Kind of claim', raw: true },
            { key: 'size', label: 'Size', align: 'right' },
            { key: 'when', label: 'Last changed' },
          ],
          rows: o.files.map((f) => ({
            name: f.directory
              ? ref(f.path)
              : `<a href="/org/${s.org.id}/raise/file?path=${encodeURIComponent(f.path)}">${h(f.path)}</a>`,
            what: f.says ?? '—',
            kind: f.directory ? '' : evidencePill(f.evidence),
            size: f.directory ? '—' : bytes(f.bytes),
            when: f.changed ? String(f.changed).slice(0, 10) : '—',
          })),
        })
        : emptyState({
          says: 'The workspace is empty. The Business Planner sets up the company this workspace is '
            + 'about; the Competitor Scout and the Market Sizer are the two that need nothing first.',
          action: action({
            href: `/org/${s.org.id}/raise/skill/plan`, label: 'Start with the plan', tone: 'quiet',
          }),
        });

      const next = o.next ? skillByKey(o.next) : null;

      return s.render('The raise', page({
        title: 'The raise',
        lede: 'Eleven skills, in the order a raise happens. Each one reads what the last one wrote, '
          + 'from one folder that belongs to this company.',
        actions: [
          action({ href: `/org/${s.org.id}/raise/outreach`, label: 'Outreach', tone: 'quiet' }),
          action({ href: `/org/${s.org.id}/raise/figures`, label: 'Figures to bring in', tone: 'quiet' }),
        ].join(' '),
        body: unavailable(o.availability)
          + (next
            ? banner({
              tone: 'info',
              says: `Next: ${next.title}.`,
              detail: next.says,
            })
            : '')
          + stages
          + section({
            title: 'The files',
            note: 'Every one of these is a file on this server that you can read, edit and take away. '
              + 'The kind of claim is from the toolkit\'s own record of how each figure was arrived at.',
            body: files,
          })
          + section({
            title: 'Where these come from',
            note: 'The eleven skills are the Seed toolkit by Jake Schincariol, MIT, vendored unchanged '
              + 'at .claude/skills. RaiseRoom adds the workspace, the authorisation and these pages.',
            body: `<p class="note">The tools read nothing but public data: the App Store's own search and `
              + 'review feeds, and SEC EDGAR. No paid service, and no key of this deployment\'s is ever '
              + 'passed to them.</p>',
          }),
      }));
    },
  },

  // ───────────────────────────────────────────────────────────── one skill ──
  {
    path: '/org/:org/raise/skill/:skill', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const r = attempt(s, () => seedkit.describeSkill(req.ctx, s.org.id, req.params.skill).body);
      if (!r.ok) return r.response;
      const { skill, status, inputs, availability } = r.value;

      const canRun = seedkit.may(req.ctx, s.org.id, 'write');

      const waiting = inputs.length
        ? table({
          columns: [
            { key: 'file', label: 'File', raw: true },
            { key: 'what', label: 'What it holds' },
            { key: 'there', label: 'There?', raw: true },
          ],
          rows: inputs.map((i) => ({
            file: ref(i.path),
            what: i.says ?? '—',
            there: i.present
              ? pill('Yes', 'good')
              : (i.writtenBy
                ? `${pill('Not yet', 'warn')} <a href="/org/${s.org.id}/raise/skill/${h(i.writtenBy)}">`
                  + `${h(skillByKey(i.writtenBy).title)} writes it</a>`
                : pill('Not yet', 'warn')),
          })),
        })
        : '<p class="note">Nothing. This is one of the places a raise can start.</p>';

      const forms = skill.commands.map((cmd) => section({
        id: `c-${cmd.name}`,
        // The plain label is the heading. The tool's own word for the command
        // is kept, in small text, for two reasons that are not decoration: it
        // is what the tool prints in its own output and in an error, and it is
        // what you type when you run the same skill in Claude Code against a
        // workspace of your own. A founder should not have to know it; somebody
        // reading upstream's SKILL.md should not have to guess it.
        title: cmd.does,
        note: cmd.summary,
        body: canRun && availability.available
          ? form({
            action: `/org/${s.org.id}/raise/skill/${h(skill.key)}`,
            csrf: s.csrf,
            // The plain label, not "Run <name>". Each one is a distinct
            // sentence, so the buttons on a page are told apart by a screen
            // reader reading only the buttons — which "Run", "Run", "Run" is
            // not, and which "Run csv" does not help with either.
            submit: cmd.does,
            body: `<input type="hidden" name="command" value="${h(cmd.name)}">`
              + cmd.args.map(controlFor).join('')
              + (cmd.args.length ? '' : '<p class="note">Nothing to fill in.</p>')
              + `<p class="note">${h(skill.tool)} <strong>${h(cmd.name)}</strong></p>`,
          })
          : emptyState({
            says: availability.available
              ? 'Running a skill needs edit access to this company.'
              : 'Not runnable on this deployment.',
          }),
      })).join('');

      return s.render(skill.title, page({
        title: `${skill.n} · ${skill.title}`,
        lede: skill.says,
        actions: action({ href: `/org/${s.org.id}/raise`, label: 'All eleven', tone: 'quiet' }),
        body: unavailable(availability)
          + (status && !status.ready
            ? banner({
              tone: 'warn',
              says: 'This skill reads a file that is not in the workspace yet.',
              detail: 'It will refuse rather than guess. The tools in this toolkit treat a missing '
                + 'input as an error, never as something to estimate.',
            })
            : '')
          + (skill.sends
            ? banner({
              tone: 'warn',
              says: 'This is the one skill that writes emails. It cannot send them.',
              detail: `Drafts are files in outreach/. A batch is approved on the outreach page, with `
                + `a daily cap of ${OUTREACH_RULES.dailyCap} and an opt-out line in every message; the `
                + 'approved messages then leave from the founder’s own mail, not from RaiseRoom.',
            })
            : '')
          + section({ title: 'What it reads', body: waiting })
          + (skill.network
            ? section({
              title: 'What it reads from outside',
              note: skill.network,
              body: '<p class="note">Public data, no account, nothing paid. This deployment’s model '
                + 'key, email token and storage secret are not passed to any Seed tool.</p>'
                + (skill.key === 'investors'
                  ? '<p class="note">SEC EDGAR requires every automated caller to say who is asking, '
                    + `so this one needs ${ref('SEC_USER_AGENT')} set on the server, or `
                    + `${ref('sec_user_agent')} in the workspace’s config.json. Without it this skill `
                    + 'refuses and the other ten are unaffected.</p>'
                  : ''),
            })
            : '')
          + forms
          + section({
            title: 'The names under the buttons, and the arguments this page does not show',
            note: `The line under each button — ${h(skill.tool)} and a word — is what that button `
              + `runs. ${skill.skill} also accepts more than the fields above.`,
            body: `<p class="note">Also ${h(skill.extraFlags ?? 'nothing else')}. The skill itself is at `
              + `${ref(`.claude/skills/${skill.skill}/SKILL.md`)} and is unchanged from upstream, so every `
              + 'argument it documents still works when the skill is run in Claude Code against a '
              + 'workspace of your own.</p>',
          }),
      }));
    },
  },

  // ──────────────────────────────────────────────────────────── run one ──
  {
    path: '/org/:org/raise/skill/:skill', method: 'POST',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      // Everything that is not the command or the CSRF token is an argument,
      // and `buildArgv` refuses any name the catalogue does not declare — so
      // this does not filter by argument name, it hands the rest of the body
      // over and lets the domain say no. A filter here would be a second list
      // of argument names to keep in step with the catalogue.
      //
      // The two names removed are this framework's, not the toolkit's: every
      // form in the product carries `csrf`, and `command` is which of the
      // skill's commands to run. Leaving either in would make `buildArgv`
      // refuse the whole run — which it did, the first time this was written,
      // and the refusal was correct.
      const { command, csrf, ...values } = req.body ?? {};

      const r = attempt(s, () => seedkit.run(req.ctx, s.org.id, {
        skill: req.params.skill, command, values,
      }));
      if (!r.ok) return r.response;
      const out = r.value.body;
      const skill = skillByKey(req.params.skill);

      // Rendered rather than redirected, and this is the one place in the
      // product where that is the right choice: the output *is* the result. A
      // redirect to the skill page would throw away the thirty-six months a
      // founder just asked for and leave them to find a file.
      // Three outcomes, not two. A data-room check reporting "0 of 25 items
      // present" exits non-zero and has not refused anything — it has done its
      // job and the answer is no. Saying "the tool refused" over that was a
      // real bug here; see `verdictOf` in src/seedkit/interface.js.
      const lede = {
        yes: `Finished in ${(out.ms / 1000).toFixed(1)}s.`,
        no: 'It ran, and the answer is no. What it found is below.',
        refused: 'It would not do that. Nothing was guessed, and anything it had already written is '
          + 'still there.',
      }[out.verdict];

      // The plain label on the result page as well, so the page you land on
      // after pressing a button is named the same as the button.
      const did = commandOf(skill, out.command).does;

      return s.render(`${skill.title} — ${did}`, page({
        title: did,
        lede,
        actions: [
          action({ href: `/org/${s.org.id}/raise/skill/${h(skill.key)}`, label: 'Run another', tone: 'quiet' }),
          action({ href: `/org/${s.org.id}/raise`, label: 'The workspace', tone: 'quiet' }),
        ].join(' '),
        body: (out.verdict === 'refused'
          ? banner({
            tone: 'error',
            says: `${skill.title} would not do that.`,
            detail: 'Its own explanation is below, as it wrote it.',
          })
          : '')
          + (out.wrote?.length
            ? section({
              title: 'What it wrote',
              body: out.wrote.map((f) => record({
                title: f,
                href: f.endsWith('/')
                  ? `/org/${s.org.id}/raise`
                  : `/org/${s.org.id}/raise/file?path=${encodeURIComponent(f)}`,
                state: 'done',
              })).join(''),
            })
            : '')
          + (out.stderr
            ? section({
              title: out.verdict === 'refused' ? 'Why it refused' : 'What it said along the way',
              body: `<pre class="code">${h(out.stderr)}</pre>`,
            })
            : '')
          + section({
            title: 'Output',
            body: out.stdout
              ? `<pre class="code">${h(out.stdout)}</pre>`
                + (out.truncated ? '<p class="note">Cut short — it printed more than this page reads back.</p>' : '')
              : emptyState({ says: 'It printed nothing.' }),
          })
          + section({
            title: 'Exactly what was run',
            note: 'Recorded in this company’s audit log with the same words.',
            body: `<p>${ref(`${skill.skill}/${skill.tool} ${out.argv.join(' ')}`)}</p>`
              + '<p class="note">The workspace directory is appended by the server, from this '
              + 'company’s id. It is not something a form can set.</p>',
          }),
      }), { status: out.verdict === 'refused' ? 409 : 200 });
    },
  },

  // ───────────────────────────────────────────────────────────── one file ──
  {
    path: '/org/:org/raise/file', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const path = req.query.get('path') ?? '';
      if (!path) {
        return s.render('A file', page({
          title: 'A file',
          lede: 'Nothing was asked for.',
          body: emptyState({
            says: 'Pick a file from the workspace.',
            action: action({ href: `/org/${s.org.id}/raise`, label: 'The workspace', tone: 'quiet' }),
          }),
        }));
      }

      const r = attempt(s, () => seedkit.readFile(req.ctx, s.org.id, path).body);
      if (!r.ok) return r.response;
      const f = r.value;
      const canEdit = seedkit.may(req.ctx, s.org.id, 'write');

      // Edited as text, or not at all. The toolkit's own design is that a
      // founder opens `assumptions.json`, changes a number and puts it back —
      // so the textarea is the feature, not a fallback. A form editor over
      // thirty assumption fields would be this product deciding which of them
      // matter, and the tool already refuses a file it cannot read.
      const editable = canEdit && !f.truncated && f.bytes < 256 * 1024;

      return s.render(path, page({
        title: path,
        lede: f.says ?? null,
        actions: [
          action({
            href: `/org/${s.org.id}/raise/file/download?path=${encodeURIComponent(path)}`,
            label: 'Download', tone: 'quiet',
          }),
          action({ href: `/org/${s.org.id}/raise`, label: 'The workspace', tone: 'quiet' }),
        ].join(' '),
        body: `<p>${evidencePill(f.evidence)} ${h(bytes(f.bytes))}</p>`
          + (f.truncated
            ? banner({
              tone: 'warn',
              says: 'Too long to show whole, so this is the first part of it.',
              detail: 'Download it to read all of it. It is not editable here while it is cut short — '
                + 'saving half a file would destroy the other half.',
            })
            : '')
          + (editable
            ? section({
              title: 'Contents',
              note: path.endsWith('.json')
                ? 'Checked as JSON when you save. A file the tools cannot parse is a tool that fails '
                  + 'on the next run instead of here.'
                : null,
              body: form({
                action: `/org/${s.org.id}/raise/file`,
                csrf: s.csrf,
                submit: 'Save',
                body: `<input type="hidden" name="path" value="${h(path)}">`
                  + textarea({ name: 'text', label: path, value: f.text, rows: 24 }),
              }),
            })
            : section({ title: 'Contents', body: `<pre class="code">${h(f.text)}</pre>` }))
          + (canEdit
            ? section({
              title: 'Remove it',
              note: 'The tool that wrote it can write it again.',
              body: form({
                action: `/org/${s.org.id}/raise/file/remove`,
                csrf: s.csrf,
                submit: 'Remove this file',
                compact: true,
                body: `<input type="hidden" name="path" value="${h(path)}">`,
              }),
            })
            : ''),
      }));
    },
  },

  {
    path: '/org/:org/raise/file/download', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const path = req.query.get('path') ?? '';
      // A download with nothing to download is a link somebody has edited or a
      // bookmark that lost its query. The workspace page is the answer to it,
      // and a redirect says so without a page of apology.
      if (!path) return { redirect: `/org/${s.org.id}/raise` };

      const r = attempt(s, () => seedkit.readFile(req.ctx, s.org.id, path).body);
      if (!r.ok) return r.response;

      // Always a download, never rendered — and that applies to `deck.html`
      // most of all. It is a whole HTML document built by a vendored tool from
      // the founder's own text, and serving it inside this application's origin
      // would let whatever is in it run as this application. As a file it is
      // exactly what the toolkit intends: one self-contained page to open,
      // present, or print to PDF.
      return {
        status: 200,
        html: r.value.text,
        contentType: 'application/octet-stream',
        headers: {
          'Content-Disposition': `attachment; filename="${encodeURIComponent(path.split('/').pop())}"`,
        },
      };
    },
  },

  {
    path: '/org/:org/raise/file', method: 'POST',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;
      const path = String(req.body?.path ?? '');
      const r = attempt(s, () => seedkit.writeFile(req.ctx, s.org.id, path, req.body?.text));
      if (!r.ok) return r.response;
      return { redirect: `/org/${s.org.id}/raise/file?path=${encodeURIComponent(path)}` };
    },
  },

  {
    path: '/org/:org/raise/file/remove', method: 'POST',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;
      const r = attempt(s, () => seedkit.removeFile(req.ctx, s.org.id, String(req.body?.path ?? '')));
      if (!r.ok) return r.response;
      return { redirect: `/org/${s.org.id}/raise` };
    },
  },

  // ───────────────────────────────────────────────────────────── outreach ──
  {
    path: '/org/:org/raise/outreach', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const r = attempt(s, () => seedkit.outreachBatch(req.ctx, s.org.id).body);
      if (!r.ok) return r.response;
      const b = r.value;
      const canApprove = seedkit.may(req.ctx, s.org.id, 'own');

      const drafts = b.drafts.length
        ? b.drafts.map((d) => record({
          title: [d.name, d.firm].filter(Boolean).join(' · ') || d.id || 'An investor',
          meta: [d.email, d.kind, Number.isFinite(d.fit) ? `fit ${d.fit}` : null]
            .filter(Boolean).join(' · '),
          state: d.optOut === false ? 'blocked' : 'attention',
          body: (d.optOut === false
            ? `<p>${pill('No opt-out line', 'bad')} This draft cannot be approved.</p>`
            : `<p>${pill('Carries an opt-out line', 'good')}</p>`)
            + (d.text ? `<pre class="code">${h(d.text)}</pre>` : '<p class="note">The file is not readable.</p>'),
        })).join('')
        : emptyState({
          says: 'No draft is waiting for a yes.',
          action: action({
            href: `/org/${s.org.id}/raise/skill/closer`, label: 'Draft a batch', tone: 'quiet',
          }),
        });

      // The batch id is not shown as a form field the page fills in for you.
      // `closer.py batch` prints it, and it changes the moment the batch
      // changes — which is the whole mechanism by which a yes means yes to
      // *these* emails. So it is typed, from what the tool printed.
      const approval = b.drafts.length && canApprove
        ? form({
          action: `/org/${s.org.id}/raise/outreach/approve`,
          csrf: s.csrf,
          submit: 'Record this yes',
          body: field({
            name: 'batch', label: 'The batch id', required: true,
            hint: 'Run the Closer’s `batch` command; it prints the id. An id that is not the batch '
              + 'waiting right now is refused, which is what stops a yes from applying to emails you '
              + 'have not read.',
          })
            + field({
              name: 'reply', label: 'Your answer, in your own words', required: true,
              hint: 'Stored word for word in this company’s audit log, against the addresses above. '
                + 'Anything that is not plainly a yes is refused rather than interpreted.',
            }),
        })
        : '';

      return s.render('Investor outreach', page({
        title: 'Investor outreach',
        lede: `${b.count} draft${b.count === 1 ? '' : 's'} waiting. Nothing has been sent.`,
        actions: action({ href: `/org/${s.org.id}/raise`, label: 'The raise', tone: 'quiet' }),
        body: unavailable(b.availability)
          + banner({
            tone: 'info',
            says: 'RaiseRoom does not send investor email, and will not.',
            detail: 'Outreach has to come from your own address or it reads as bulk and damages your '
              + 'domain — and RaiseRoom’s own sender is for account mail, with a privacy policy that '
              + 'says the email provider never holds a counterparty’s name. So this page drafts, '
              + 'records your yes, and hands you the files. Sending them is yours.',
          })
          + (b.withoutOptOut.length
            ? banner({
              tone: 'error',
              says: `${b.withoutOptOut.length} draft${b.withoutOptOut.length === 1 ? '' : 's'} has no `
                + 'opt-out line, so this batch cannot be approved.',
              detail: 'Every cold email carries a way to stop it. Draft the batch again.',
            })
            : '')
          + section({
            title: 'The rules this page keeps',
            body: table({
              columns: [{ key: 'rule', label: 'Rule' }, { key: 'value', label: '' }],
              rows: [
                { rule: 'New emails a day, at most', value: String(OUTREACH_RULES.dailyCap) },
                { rule: 'Times one investor is ever contacted', value: String(OUTREACH_RULES.maxTouches) },
                { rule: 'Follow-ups, in business days', value: OUTREACH_RULES.followUpDays.join(' and ') },
                { rule: 'A reply ends the follow-ups', value: 'Always' },
                { rule: 'A no, an opt-out or a bounce', value: 'Ends that thread for good' },
                { rule: 'Sent automatically', value: 'Never, by anything here' },
              ],
            }),
          })
          + section({ title: 'Waiting for a yes', body: drafts })
          + (approval
            ? section({
              title: 'Approve this batch',
              note: 'Read every draft above first. This records your consent to these specific '
                + 'messages, to these specific addresses.',
              body: approval,
            })
            : (b.drafts.length
              ? section({
                title: 'Approve this batch',
                body: emptyState({ says: 'Approving outreach is the account owner’s to do.' }),
              })
              : ''))
          + (b.approvedWaiting.length
            ? section({
              title: 'Approved, and yours to send',
              note: 'These are files. Send each from your own mail.',
              body: table({
                columns: [
                  { key: 'who', label: 'Investor' },
                  { key: 'email', label: 'To' },
                  { key: 'file', label: 'File', raw: true },
                  { key: 'when', label: 'Approved' },
                ],
                rows: b.approvedWaiting.map((a) => ({
                  who: a.name ?? a.id ?? '—',
                  email: a.email ?? '—',
                  file: a.file
                    ? `<a href="/org/${s.org.id}/raise/file/download?path=${
                      encodeURIComponent(`outreach/${String(a.file).replace(/^outreach\//, '')}`)}">${h(a.file)}</a>`
                    : '—',
                  when: a.approvedOn ?? '—',
                })),
              }),
            })
            : '')
          + section({
            title: 'The funnel',
            body: Object.keys(b.funnel).length
              ? table({
                columns: [{ key: 'state', label: 'State' }, { key: 'n', label: 'Investors', align: 'right' }],
                rows: Object.entries(b.funnel).map(([state, n]) => ({
                  state: String(state).replace(/_/g, ' '), n: String(n),
                })),
              })
              : emptyState({ says: 'No conversation has started.' }),
          }),
      }));
    },
  },

  {
    path: '/org/:org/raise/outreach/approve', method: 'POST',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const r = attempt(s, () => seedkit.approveOutreach(req.ctx, s.org.id, {
        batch: req.body?.batch, reply: req.body?.reply,
      }), { title: 'Not approved' });
      if (!r.ok) return r.response;
      const out = r.value.body;

      return s.render('Approved', page({
        title: 'Approved',
        lede: `Your yes is recorded for ${out.approved} message${out.approved === 1 ? '' : 's'}. `
          + 'None of them has been sent.',
        actions: action({ href: `/org/${s.org.id}/raise/outreach`, label: 'The outreach page', tone: 'quiet' }),
        body: banner({
          tone: 'info',
          says: out.nextStep,
          detail: 'Download each one from the outreach page and send it from your own mail. When you '
            + 'have, record it with the Closer’s `log` command so the follow-up dates are right.',
        })
          + section({
            title: 'What was recorded',
            body: `<p>Batch ${ref(out.batch)}.</p><p>Your words: ${ref(out.reply)}</p>`
              + '<p class="note">Both are in this company’s audit log, with the addresses the batch '
              + 'was for.</p>',
          })
          + (out.stdout ? section({ title: 'What the Closer said', body: `<pre class="code">${h(out.stdout)}</pre>` }) : ''),
      }));
    },
  },

  // ───────────────────────────────────────── into the fact store ──
  {
    path: '/org/:org/raise/figures', method: 'GET',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      const r = attempt(s, () => seedkit.importable(req.ctx, s.org.id).body);
      if (!r.ok) return r.response;
      const i = r.value;
      const canImport = seedkit.may(req.ctx, s.org.id, 'write');

      const rows = i.candidates.map((c) => {
        const sources = c.sources.length
          ? c.sources.map((x) => `${h(x.name)}: ${h(x.source)}`).join('<br>')
          : (c.method ? h(c.method) : '—');
        const assumed = c.assumptions.length
          ? `<p class="note">${pill('Rests on an assumption', 'warn')} ${
            c.assumptions.map((x) => h(x.name)).join(', ')}</p>`
          : '';
        return {
          pick: canImport
            ? `<input type="checkbox" name="refs" value="${h(c.ref)}" aria-label="${h(c.label)}">`
            : '',
          label: h(c.label),
          value: `${h(c.value.toLocaleString('en-US'))}${c.unit ? ` ${h(c.unit)}` : ''}`,
          kind: `${evidencePill(c.evidence)}${assumed}`,
          from: `${ref(c.file)}<br><span class="note">${sources}</span>`,
        };
      });

      const picker = rows.length && canImport
        ? form({
          action: `/org/${s.org.id}/raise/figures`,
          csrf: s.csrf,
          submit: 'Bring the ticked figures in',
          body: table({
            columns: [
              { key: 'pick', label: '', raw: true },
              { key: 'label', label: 'Figure', raw: true },
              { key: 'value', label: 'Value', align: 'right', raw: true },
              { key: 'kind', label: 'Kind of claim', raw: true },
              { key: 'from', label: 'From', raw: true },
            ],
            rows,
          }),
        })
        : (rows.length
          ? table({
            columns: [
              { key: 'label', label: 'Figure', raw: true },
              { key: 'value', label: 'Value', align: 'right', raw: true },
              { key: 'kind', label: 'Kind of claim', raw: true },
              { key: 'from', label: 'From', raw: true },
            ],
            rows,
          })
          : emptyState({
            says: 'Nothing to bring in yet. The Market Sizer and the Financial Modeler are the two '
              + 'that produce figures this store can hold.',
            action: action({
              href: `/org/${s.org.id}/raise/skill/market`, label: 'Size the market', tone: 'quiet',
            }),
          }));

      return s.render('Figures to bring in', page({
        title: 'Figures to bring in',
        lede: 'The raise workspace holds numbers. The fact store holds numbers somebody has looked at '
          + 'and stood behind. This is the step between the two, and it is one figure at a time.',
        actions: action({ href: `/org/${s.org.id}/raise`, label: 'The raise', tone: 'quiet' }),
        body: unavailable(i.availability)
          + (i.note ? banner({ tone: 'info', says: i.note }) : '')
          + section({ title: 'Available', body: picker })
          + (i.excluded.length
            ? section({
              title: 'Not offered, and why',
              note: 'These are in the workspace and are staying there.',
              body: i.excluded.map((e) => record({
                title: e.label,
                meta: e.file,
                state: 'blocked',
                body: `<p class="note">${h(e.why)}</p>`,
              })).join(''),
            })
            : ''),
      }));
    },
  },

  {
    path: '/org/:org/raise/figures', method: 'POST',
    handle: (req) => {
      const s = shell({ ...req, section: 'raise' });
      if (!s.ok) return s.response;

      // A single checkbox arrives as a string and several as an array; the
      // service layer wants a list either way. `parseForm` in server.js is
      // where that shape comes from and it is deliberate — taking only the
      // last value would silently drop figures somebody ticked.
      const refs = [].concat(req.body?.refs ?? []);

      const r = attempt(s, () => seedkit.importFacts(req.ctx, s.org.id, { refs }),
        { title: 'Nothing brought in' });
      if (!r.ok) return r.response;
      const out = r.value.body;

      return s.render('Brought in', page({
        title: 'Brought in',
        lede: `${out.count} figure${out.count === 1 ? '' : 's'} is now in the fact store, recorded as `
          + 'entered by you.',
        actions: [
          action({ href: `/org/${s.org.id}/facts`, label: 'The figures', tone: 'quiet' }),
          action({ href: `/org/${s.org.id}/raise/figures`, label: 'Bring in more', tone: 'quiet' }),
        ].join(' '),
        body: section({
          title: 'What was recorded',
          note: 'Each one carries the file it came from and the source the Seed tool had for it, in '
            + 'this company’s audit log.',
          body: out.facts.map((f) => record({
            title: f.label,
            meta: `${f.fact_key} · from ${f.imported_from}`,
            state: 'done',
            body: `<p>${figure({
              value: f.value_numeric, label: f.label, unit: f.unit ?? null,
            })} ${evidencePill(f.evidence)}</p>`,
          })).join(''),
        }),
      }), { status: 201 });
    },
  },
];
