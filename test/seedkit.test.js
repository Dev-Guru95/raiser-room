/**
 * The Seed toolkit: the catalogue, the workspace, the service surface and the
 * pages.
 *
 * No Python runs here. `src/seedkit/fake.js` stands where the interpreter is,
 * for the same reason `src/advisor/fake.js` stands where the model is: what
 * these tests are about is what this product does with a result and what it
 * refuses to do before asking for one, and that is the half a test can hold to
 * an answer. The eleven tools have their own test suite, upstream, in Python.
 *
 * The assertions that matter most, in order:
 *
 *   1. One organisation's workspace cannot be reached from another's request.
 *      Three tests, at three layers, because this is the one that would be
 *      serious.
 *   2. `--dir` is never settable from a form. The whole isolation story rests
 *      on it, so it is asserted directly rather than inferred.
 *   3. Nothing is sent. The emailer is handed in and asserted untouched.
 *   4. An assumption never becomes a fact.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { freshDb, ctxFor, fakeStorage, expectRefusal, FIXTURE_LEGAL_DIR } from './helpers.js';
import { createApp } from '../src/web/server.js';
import * as auth from '../src/web/auth.js';
import * as svc from '../src/api/service.js';
import * as seedkit from '../src/api/seedkit.js';
import { seedWorkspaces } from '../src/seedkit/workspace.js';
import { fakeSeedkitRunner, REFUSALS, NEGATIVE } from '../src/seedkit/fake.js';
import { SKILLS_DIR, WITHHELD, SECRETISH, childEnv } from '../src/seedkit/python.js';
import { verdictOf } from '../src/seedkit/interface.js';
import {
  SEED_SKILLS, SEED_SKILL_KEYS, STAGES, WORKSPACE_FILES, OUTREACH_RULES,
  buildArgv, skillByKey, commandOf, workflowStatus, nextStep, assertWorkspacePath,
  assertApprovalReply, carriesOptOut, evidenceOf,
} from '../src/domain/seedkit.js';

const here = dirname(fileURLToPath(import.meta.url));

/** A fresh workspace root per test, so no two tests share a directory. */
const freshRoot = () => mkdtempSync(join(tmpdir(), 'raiseroom-seed-'));

/**
 * A database, an organisation, and a workspace.
 *
 * `scripted` is passed straight to the fake runner. `emailer` is handed in
 * unconditionally and never used by anything in this module — which is the
 * point, and `nothing is ever sent from here` asserts it.
 */
function withRaise({ scripted = {}, role = 'OWNER', runner = true } = {}) {
  const db = freshDb();
  const root = freshRoot();
  const workspaces = seedWorkspaces({ root });
  const sent = [];
  const emailer = { id: 'fake', version: '1', send: (m) => { sent.push(m); return { id: 'm1' }; } };

  const owner = ctxFor(db, 'owner-1', 'owner@example.com');
  const org = svc.createOrganisation(owner, { name: 'Leashly', path: 'RAISE' }).body.organisation;

  const seed = runner ? fakeSeedkitRunner({ scripted, workspaces }) : null;

  // The caller under test. A role other than OWNER gets its own membership,
  // because `createOrganisation` makes whoever called it the owner.
  let userId = 'owner-1';
  if (role !== 'OWNER') {
    userId = `member-${role.toLowerCase()}`;
    db.insert('membership', {
      org_id: org.id, user_id: userId, email: `${userId}@example.com`, role,
      created_at: owner.now(),
    });
  }

  const ctx = {
    ...ctxFor(db, userId, `${userId}@example.com`),
    storage: fakeStorage(),
    emailer,
    seedkit: seed,
    seedWorkspaces: workspaces,
  };

  return { db, ctx, org, root, workspaces, runner: seed, emailer, sent, ownerCtx: owner };
}

// ═══════════════════════════════════════════════════ the vendored skills ══

test('all eleven skills are vendored, and the catalogue points at files that exist', () => {
  assert.equal(SEED_SKILLS.length, 11, 'the toolkit is eleven skills');
  assert.equal(new Set(SEED_SKILL_KEYS).size, 11, 'every key is distinct');

  for (const skill of SEED_SKILLS) {
    const dir = join(SKILLS_DIR, skill.skill);
    assert.ok(existsSync(dir), `${skill.skill} is not vendored at .claude/skills`);
    assert.ok(existsSync(join(dir, 'SKILL.md')), `${skill.skill} has no SKILL.md`);
    assert.ok(existsSync(join(dir, skill.tool)),
      `${skill.skill}/${skill.tool} is declared in the catalogue but is not on disk`);
  }
});

test('nothing but the toolkit is under .claude/skills', () => {
  // This caught a real one: probing the Windows `python3` shim with
  // `.claude/skills` as the working directory left a `Python/_cache` folder
  // behind, which then went out in a deploy before anyone noticed. A directory
  // this repository calls vendored and unchanged has to be checkable, and
  // "eleven skills are present" does not catch a twelfth thing appearing.
  const allowed = new Set([
    ...SEED_SKILLS.map((s) => s.skill),
    'README.md',
    'LICENSE-seed-skill',
  ]);
  for (const entry of readdirSync(SKILLS_DIR)) {
    assert.ok(allowed.has(entry),
      `.claude/skills holds ${entry}, which is neither one of the eleven skills nor this `
      + 'repository’s note about them. If a tool wrote it, delete it; if it belongs, say so here.');
  }
});

test('the vendored SKILL.md files still carry upstream’s own name, so an edit here would show', () => {
  // Not a checksum: upstream will release again and a checksum would fail on a
  // deliberate update, which is a test that trains people to delete it. What is
  // asserted is the one property this repository promised — the frontmatter
  // names the skill upstream named, so a rewrite would be visible.
  for (const skill of SEED_SKILLS) {
    const text = readFileSync(join(SKILLS_DIR, skill.skill, 'SKILL.md'), 'utf8');
    assert.match(text, new RegExp(`^name:\\s*${skill.skill}$`, 'm'),
      `${skill.skill}/SKILL.md does not declare itself as ${skill.skill}`);
  }
});

test('the investor form offers the one field The Closer refuses to draft without', () => {
  // Found by running all eleven on the live deployment: an investor added
  // through these pages had no personal line, so The Closer reported "Drafted
  // 0 intros" and the reason never reached the screen. The field exists
  // upstream; this form simply did not offer it, which made skill 07 look
  // broken while behaving exactly as designed.
  const add = commandOf(skillByKey('investors'), 'add');
  const line = add.args.find((a) => a.name === 'personal-line');
  assert.ok(line, 'investors add must offer --personal-line');
  assert.match(line.hint ?? '', /refused/,
    'and say why it matters, because an empty optional field looks optional');
});

test('every argument this product offers is one the vendored tool accepts', () => {
  // The catalogue is hand-written against upstream's argparse. A flag that
  // upstream does not have is a 400 at the moment a founder presses the
  // button; a flag upstream has and this omits is a feature quietly missing,
  // which is how the personal line was lost. This checks the first direction
  // for every one of them.
  for (const skill of SEED_SKILLS) {
    const source = readFileSync(join(SKILLS_DIR, skill.skill, skill.tool), 'utf8');
    for (const cmd of skill.commands) {
      for (const a of cmd.args) {
        if (!a.flag) continue;
        assert.ok(source.includes(`"${a.flag}"`) || source.includes(`'${a.flag}'`),
          `${skill.key} ${cmd.name} offers ${a.flag}, which ${skill.tool} does not accept`);
      }
    }
  }
});

test('every command is labelled in plain English, and no two on a page read alike', () => {
  // The headings and the buttons on a skill's page are `does`, not `name`. A
  // command added without one would render a heading of `undefined`, and a
  // founder would be asked to press a button called `csv`.
  for (const skill of SEED_SKILLS) {
    const labels = [];
    for (const cmd of skill.commands) {
      assert.equal(typeof cmd.does, 'string',
        `${skill.key} ${cmd.name} has no plain-English label`);
      assert.ok(cmd.does.length > 3 && cmd.does !== cmd.name,
        `${skill.key} ${cmd.name}'s label is not plainer than its name`);
      assert.match(cmd.does, /^[A-Z]/,
        `${skill.key} ${cmd.name}'s label is a button and a heading, so it starts capitalised`);
      assert.doesNotMatch(cmd.does, /[.]$/,
        `${skill.key} ${cmd.name}'s label is a label, not a sentence with a full stop`);
      labels.push(cmd.does);
    }
    assert.equal(new Set(labels).size, labels.length,
      `two commands of ${skill.key} read the same, so two buttons on one page are `
      + 'indistinguishable to anybody reading only the buttons');
  }
});

test('the tool’s own name for a command is still reachable, because errors use it', () => {
  // `commandOf` is keyed by the real name and nothing else: the plain label is
  // for reading, and a page that posted a label would be a page whose form
  // stops working the day somebody improves the wording.
  const model = skillByKey('model');
  assert.equal(commandOf(model, 'run').does, 'Calculate the thirty-six months');
  assert.throws(() => commandOf(model, 'Calculate the thirty-six months'),
    (err) => err.code === 'no_such_command');
});

test('no stage heading repeats the name of the page it sits on', () => {
  // The page is "The raise". A stage inside it called "The raise" was shipped
  // and read as a mistake, because it is one: a heading that repeats the title
  // tells a reader nothing about where they have got to.
  for (const stage of STAGES) {
    assert.notEqual(stage.label.toLowerCase(), 'the raise',
      `the ${stage.key} stage is called "${stage.label}", which is the page's own title`);
  }
});

test('a blocked skill names the steps to run, never a file name', async () => {
  // What this replaced, verbatim from the live page: "Waiting for
  // competitors.json — Competitor Scout writes it, model.json — Financial
  // Modeler writes it, market.json — Market Sizer writes it, investors.json
  // — Investor Finder writes it, pipeline.json — The Closer writes it."
  // Accurate, and it asks a founder to care about five file names to work out
  // what to click.
  const app = await serve();
  try {
    const html = await (await app.get(`/org/${app.org.id}/raise`)).text();
    const card = html.slice(html.indexOf('Pitch Coach'), html.indexOf('Term Sheet Reader'));

    assert.match(card, /Run .*Competitor Scout.*Market Sizer.*Financial Modeler.*Investor Finder.*The Closer.* first\./s,
      'the five earlier steps, named and in the order they appear on the page');
    assert.doesNotMatch(card, /\.json/,
      'a blocked card leads with steps, not file names — the files are in the table below');
    assert.doesNotMatch(card, /writes it/,
      '"X writes it" is about the plumbing, not about what to do next');
  } finally { await app.close(); }
});

test('a blocked card says what to do before it says what the skill is for', async () => {
  // The order on the card is the order a blocked reader needs: the badge, then
  // the step to run, then the description. It used to be badge, description,
  // step — which put the only actionable line last and in the quietest type,
  // and ran the badge into a sentence it is not part of.
  const app = await serve();
  try {
    const html = await (await app.get(`/org/${app.org.id}/raise`)).text();
    const card = html.slice(html.indexOf('Business Planner'), html.indexOf('Pitch Deck Designer'));

    const action = card.indexOf('Run <a');
    const described = card.indexOf('The nine sections');
    assert.ok(action > -1 && described > -1, 'both lines are on the card');
    assert.ok(action < described,
      'what to do about it comes before what it is for, on a card you cannot use yet');
  } finally { await app.close(); }
});

test('a skill that feeds itself is sent to its own first button, not round in a circle', async () => {
  const app = await serve();
  try {
    const html = await (await app.get(`/org/${app.org.id}/raise`)).text();
    const card = html.slice(html.indexOf('Financial Modeler'), html.indexOf('Business Planner'));

    // Its own `init` writes assumptions.json, so the answer is a button on its
    // own page — and the link carries the anchor that scrolls to that button.
    assert.match(card, /its own <a[^>]*#c-init"[^>]*>Start with the example numbers<\/a>/,
      'the modeller is sent to its own first step, with the anchor to it');
    assert.doesNotMatch(card, /Financial Modeler<\/a> writes it/,
      'a card must never tell a reader to wait for the skill they are looking at');
  } finally { await app.close(); }
});

test('a skill is not "done" because its own example file exists', () => {
  // The modeller's `init` writes assumptions.json, which the modeller then
  // reads. That file is scaffolding: having one means you can start, not that
  // thirty-six months have been calculated.
  const withExample = workflowStatus(['assumptions.json']).find((s) => s.key === 'model');
  assert.equal(withExample.ready, true, 'it can run now');
  assert.equal(withExample.done, false, 'but nothing has been modelled yet');

  const modelled = workflowStatus(['assumptions.json', 'model.json', 'model.csv'])
    .find((s) => s.key === 'model');
  assert.equal(modelled.done, true);
});

test('a skill waiting on a file it writes itself is pointed at the step, not at itself', () => {
  // Investor Updates reads metrics.json and its own first command creates one.
  // The page must not render "Investor Updates writes it" on the Investor
  // Updates row, which sends a reader in a circle.
  const selfFed = SEED_SKILLS.filter((s) => s.reads.some((f) => s.writes.includes(f)));
  assert.ok(selfFed.length > 0, 'if this is ever empty the page code below is dead');
  for (const skill of selfFed) {
    assert.ok(skill.commands.length > 0 && skill.commands[0].does,
      `${skill.key} feeds itself, so its first command is what the page offers instead of a `
      + 'link back to the same skill — it has to have a label');
  }
});

test('every stage holds at least one skill, and every skill a declared stage', () => {
  const stages = new Set(STAGES.map((s) => s.key));
  for (const skill of SEED_SKILLS) {
    assert.ok(stages.has(skill.stage), `${skill.key} is in no declared stage`);
  }
  for (const stage of STAGES) {
    assert.ok(SEED_SKILLS.some((s) => s.stage === stage.key),
      `the ${stage.key} stage holds nothing, so it is a heading over an empty list`);
  }
});

test('every file a skill reads is a file some skill writes, or is declared', () => {
  const declared = new Set(WORKSPACE_FILES.map((f) => f.path));
  for (const skill of SEED_SKILLS) {
    for (const path of [...skill.reads, ...skill.writes]) {
      assert.ok(declared.has(path),
        `${skill.key} names ${path}, which the workspace table does not describe — so a page would `
        + 'show it without saying what kind of claim it holds');
    }
  }
});

// ════════════════════════════════════════════════════════════ the argv ══

test('a form cannot set --dir, which is the whole of the isolation story', () => {
  const scout = skillByKey('scout');
  expectRefusal(() => buildArgv(scout, 'find', { term: 'dog walking', dir: '/etc' }),
    'unknown_argument', 400);
  // Nor by any other name the catalogue does not declare.
  expectRefusal(() => buildArgv(scout, 'find', { term: 'x', '--dir': '/etc' }),
    'unknown_argument', 400);
  expectRefusal(() => buildArgv(scout, 'find', { term: 'x', offline: '/tmp' }),
    'unknown_argument', 400);
});

test('an unknown argument is refused rather than dropped', () => {
  // Dropping it would mean a tool quietly run with different arguments than the
  // page displayed, which is worse than an error: the audit row would be
  // truthful about an argv nobody intended.
  expectRefusal(() => buildArgv(skillByKey('market'), 'show', { typo: '1' }),
    'unknown_argument', 400);
});

test('an argv puts the subcommand first, then positionals, then flags', () => {
  const argv = buildArgv(skillByKey('scout'), 'compare', {
    apps: 'rover\nwag\n\n', stars: '2', write: '1',
  });
  assert.deepEqual(argv, ['compare', 'rover', 'wag', '--stars', '2', '--write']);
});

test('a repeatable argument is one line per value, and blank lines are dropped', () => {
  const argv = buildArgv(skillByKey('updates'), 'add', {
    month: '2026-11',
    highlight: 'Signed three cities\n\nHired a CTO\n',
  });
  assert.deepEqual(argv,
    ['add', '--month', '2026-11', '--highlight', 'Signed three cities', '--highlight', 'Hired a CTO']);
});

test('a flag is present or absent, never a value', () => {
  const model = skillByKey('model');
  assert.deepEqual(buildArgv(model, 'run', { write: '1' }), ['run', '--write']);
  assert.deepEqual(buildArgv(model, 'run', { write: '' }), ['run']);
  assert.deepEqual(buildArgv(model, 'run', { write: 'false' }), ['run'],
    'a checkbox cannot express "this flag, set to false", so anything falsy means unchecked');
  assert.deepEqual(buildArgv(model, 'run', {}), ['run']);
});

test('a required argument that is blank is refused, and the message names the field', () => {
  const err = expectRefusal(() => buildArgv(skillByKey('plan'), 'init', { name: '  ' }),
    'argument_required', 400);
  assert.match(err.message, /Company name/);
});

test('a figure may be written as a founder writes one, and prose may not', () => {
  const plan = skillByKey('plan');
  for (const raise of ['1500000', '$1.5M', '750k', '1,500,000']) {
    assert.ok(buildArgv(plan, 'init', { name: 'A', 'one-liner': 'B', raise }).includes(raise),
      `${raise} is a way people write an amount`);
  }
  expectRefusal(() => buildArgv(plan, 'init', { name: 'A', 'one-liner': 'B', raise: 'a lot' }),
    'not_a_figure', 400);
});

test('a date, a month and a colour are each checked in their own shape', () => {
  expectRefusal(() => buildArgv(skillByKey('investors'), 'formd', { q: 'pet care', since: '2026' }),
    'not_a_date', 400);
  expectRefusal(() => buildArgv(skillByKey('updates'), 'add', { month: '2026-13' }),
    'not_a_month', 400);
  expectRefusal(() => buildArgv(skillByKey('deck'), 'build', { brand: 'navy' }),
    'not_a_colour', 400);
});

test('a choice outside its options is refused', () => {
  expectRefusal(() => buildArgv(skillByKey('dataroom'), 'check', { stage: 'whenever' }),
    'not_an_option', 400);
  assert.deepEqual(buildArgv(skillByKey('dataroom'), 'check', { stage: 'before' }),
    ['check', '--stage', 'before']);
});

test('a count outside its range is refused rather than clamped', () => {
  expectRefusal(() => buildArgv(skillByKey('scout'), 'themes', { app: '123', pages: '40' }),
    'out_of_range', 400);
  // Clamping would run a tool with a number nobody chose and report success.
  assert.deepEqual(buildArgv(skillByKey('scout'), 'themes', { app: '123', pages: '3' }),
    ['themes', '123', '--pages', '3']);
});

test('a newline in a one-line argument is refused', () => {
  expectRefusal(() => buildArgv(skillByKey('plan'), 'init', {
    name: 'Leashly\nand something else', 'one-liner': 'B',
  }), 'argument_not_one_line', 400);
});

test('a file argument cannot leave the workspace', () => {
  for (const bad of ['../../etc/passwd', '/etc/passwd', '..%2fsecrets', 'a\\b', '-rf']) {
    assert.throws(() => buildArgv(skillByKey('terms'), 'scan', { file: bad }),
      (err) => ['path_escapes', 'path_not_relative'].includes(err.code),
      `${bad} should not be accepted as a file in the workspace`);
  }
  assert.deepEqual(buildArgv(skillByKey('terms'), 'scan', { file: 'terms/sheet.txt' }),
    ['scan', 'terms/sheet.txt']);
});

test('a skill or a command that does not exist is a 404, not a 500', () => {
  expectRefusal(() => skillByKey('nonsense'), 'no_such_skill', 404);
  expectRefusal(() => buildArgv(skillByKey('model'), 'obliterate', {}), 'no_such_command', 404);
});

// ════════════════════════════════════════════════════ workspace paths ══

test('a workspace path is refused in every shape that escapes', () => {
  const REFUSED = ['path_escapes', 'path_not_relative', 'blank_path', 'path_too_long'];
  for (const bad of [
    '../other-org/model.json', 'a/../../b', '/absolute', 'C:/windows', 'back\\slash',
    '..%2F..%2Fetc', 'a//b', './here', 'a/./b', '-flag', 'a/-flag', '',
  ]) {
    assert.throws(() => assertWorkspacePath(bad), (err) => REFUSED.includes(err.code),
      `"${bad}" was accepted`);
  }
  for (const good of ['model.json', 'reviews/123.json', 'dataroom/01 Company/notes.md']) {
    assert.equal(assertWorkspacePath(good), good);
  }
});

test('the encoded form is checked too, because ..%2f is the same attempt wearing a hat', () => {
  assert.throws(() => assertWorkspacePath('a/%2E%2E/b'), (err) => err.code === 'path_escapes');
});

// ══════════════════════════════════════════════ where the workflow is ══

test('the two skills that need nothing are ready in an empty workspace', () => {
  const status = workflowStatus([]);
  const ready = status.filter((s) => s.ready).map((s) => s.key);
  assert.ok(ready.includes('scout'), 'the competitor scout starts a raise');
  assert.ok(ready.includes('market'), 'so does the market sizer');
  assert.ok(!ready.includes('deck'), 'the deck cannot be built before the plan exists');
});

test('a skill names the file it is waiting for, not the skill that writes it', () => {
  const deck = workflowStatus([]).find((s) => s.key === 'deck');
  assert.deepEqual(deck.blockedBy, ['plan.json'],
    'a founder who copied a plan.json in by hand has satisfied the dependency');
  const unblocked = workflowStatus(['plan.json']).find((s) => s.key === 'deck');
  assert.ok(unblocked.ready);
});

test('a directory counts as present once anything is inside it', () => {
  const before = workflowStatus(['competitors.json']).find((s) => s.key === 'scout');
  assert.equal(before.done, false, 'the scout also writes reviews/');
  const after = workflowStatus(['competitors.json', 'reviews/', 'reviews/123.json'])
    .find((s) => s.key === 'scout');
  assert.equal(after.done, true);
});

test('the next step is the first thing in order that is ready and not done', () => {
  assert.equal(nextStep([]), 'scout');
  assert.equal(nextStep(['competitors.json', 'reviews/x.json']), 'market');
});

// ═══════════════════════════════════════════════════ the workspace ══

test('two organisations get two directories, and neither path reaches the other', () => {
  const root = freshRoot();
  const workspaces = seedWorkspaces({ root });
  const a = workspaces.for('org-aaa');
  const b = workspaces.for('org-bbb');

  a.ensure(); b.ensure();
  a.write('model.json', '{"mine":true}');

  assert.notEqual(a.dir, b.dir);
  assert.equal(b.read('model.json'), null, "one organisation's file is not in another's workspace");
  assert.throws(() => b.read('../org-aaa/model.json'), (err) => err.code === 'path_escapes');
});

test('an organisation id that is not an id is refused, loudly', () => {
  const workspaces = seedWorkspaces({ root: freshRoot() });
  for (const bad of ['../escape', 'a/b', '', 'x'.repeat(100)]) {
    expectRefusal(() => workspaces.for(bad), 'bad_workspace_owner', 500);
  }
});

test('the workspace lists files and directories, sorted, with sizes', () => {
  const workspaces = seedWorkspaces({ root: freshRoot() });
  const ws = workspaces.for('org-1');
  ws.ensure();
  ws.write('model.json', '{"a":1}');
  ws.write('reviews/999.json', '[]');

  const paths = ws.list().map((f) => f.path);
  assert.deepEqual(paths, ['model.json', 'reviews/', 'reviews/999.json']);
  assert.equal(ws.list().find((f) => f.path === 'reviews/').directory, true);
  assert.equal(ws.list().find((f) => f.path === 'model.json').bytes, 7);
});

test('a file too long to show is reported as cut short, not quietly truncated', () => {
  const ws = seedWorkspaces({ root: freshRoot() }).for('org-1');
  ws.ensure();
  ws.write('big.txt', 'x'.repeat(5000));
  const read = ws.readText('big.txt', { maxBytes: 100 });
  assert.equal(read.truncated, true);
  assert.equal(read.bytes, 5000);
  assert.equal(read.text.length, 100);
});

test('the workspace itself is not a file in it', () => {
  const ws = seedWorkspaces({ root: freshRoot() }).for('org-1');
  ws.ensure();
  assert.throws(() => ws.remove('.'), (err) => err.code === 'path_escapes');
});

// ══════════════════════════════════════════════════ authorisation ══

test('a non-member sees nothing, and gets a 404 rather than a 403', () => {
  const { db, org, workspaces } = withRaise();
  const stranger = {
    ...ctxFor(db, 'stranger'), seedWorkspaces: workspaces, seedkit: fakeSeedkitRunner(),
  };
  // 404, never 403 — a 403 confirms the organisation exists, and a company in a
  // confidential process should not be confirmable by a stranger.
  expectRefusal(() => seedkit.overview(stranger, org.id), 'not_found', 404);
  expectRefusal(() => seedkit.run(stranger, org.id, { skill: 'model', command: 'run' }),
    'not_found', 404);
  expectRefusal(() => seedkit.readFile(stranger, org.id, 'model.json'), 'not_found', 404);
});

test('a viewer can read the workspace and cannot run anything', () => {
  const { ctx, org } = withRaise({ role: 'VIEWER' });
  assert.equal(seedkit.overview(ctx, org.id).status, 200);
  expectRefusal(() => seedkit.run(ctx, org.id, { skill: 'model', command: 'run' }), 'forbidden', 403);
  expectRefusal(() => seedkit.writeFile(ctx, org.id, 'a.txt', 'x'), 'forbidden', 403);
});

test('an editor can run a skill and cannot approve outreach', () => {
  const { ctx, org } = withRaise({ role: 'EDITOR' });
  assert.equal(seedkit.run(ctx, org.id, { skill: 'model', command: 'funds' }).status, 200);
  // `own`, because this is the one act that ends with a message in somebody
  // else's inbox.
  expectRefusal(() => seedkit.approveOutreach(ctx, org.id, { batch: 'abc', reply: 'yes' }),
    'forbidden', 403);
});

// ════════════════════════════════════════════════════════ running ══

test('the runner is handed the organisation’s own directory, appended by us', () => {
  const { ctx, org, runner, workspaces } = withRaise();
  seedkit.run(ctx, org.id, { skill: 'scout', command: 'find', values: { term: 'dog walking' } });

  const call = runner.lastCall;
  assert.equal(call.skill, 'seed-scout');
  assert.equal(call.tool, 'scout.py');
  assert.deepEqual(call.argv, ['find', 'dog walking']);
  // The argv carries no --dir at all. It is appended by the runner, from here.
  assert.ok(!call.argv.includes('--dir'));
  assert.equal(call.dir, workspaces.for(org.id).dir);
});

test('no key of this deployment reaches a tool, and only the investor finder gets a contact', () => {
  const { ctx, org, runner } = withRaise();
  seedkit.run(ctx, org.id, { skill: 'model', command: 'funds' });
  assert.deepEqual(runner.lastCall.env, {},
    'ten of the eleven tools are given nothing from the environment');

  const before = process.env.SEC_USER_AGENT;
  process.env.SEC_USER_AGENT = 'A Founder founder@example.com';
  try {
    seedkit.run(ctx, org.id, {
      skill: 'investors', command: 'formd', values: { q: 'pet care', since: '2026-01-01' },
    });
    assert.deepEqual(runner.lastCall.env, { SEC_USER_AGENT: 'A Founder founder@example.com' },
      'EDGAR requires a caller to name itself; nothing else is passed');
  } finally {
    if (before === undefined) delete process.env.SEC_USER_AGENT;
    else process.env.SEC_USER_AGENT = before;
  }
});

test('a run is recorded in the audit log with the argv it actually used', () => {
  const { ctx, db, org } = withRaise();
  seedkit.run(ctx, org.id, {
    skill: 'market', command: 'bottom-up', values: {
      customers: '1900000', 'customers-source': 'https://example.org/homes',
      frequency: '48', 'frequency-source': 'assumption: four a month',
      price: '25', 'price-source': 'https://example.org/pricing', write: '1',
    },
  });
  const row = db.find('audit_log', { org_id: org.id }).find((r) => r.action === 'seed.run');
  assert.ok(row, 'a run writes an audit row');
  const meta = JSON.parse(row.metadata);
  assert.equal(meta.command, 'bottom-up');
  assert.ok(meta.argv.includes('--write'));
  assert.ok(meta.argv.includes('https://example.org/homes'),
    'the sources a founder typed are in the log, so a figure stays traceable to the moment it was chosen');
});

test('a run reports what it actually changed, not what happens to exist', () => {
  // `market check` writes nothing. The first version of this reported
  // "wrote: market.json" for it, because the file was already there and
  // `market.json` is one of the skill's declared outputs. In a product whose
  // claim is that you can tell where a figure came from, a run that overstates
  // what it touched is the wrong kind of wrong.
  const h = withRaise({
    scripted: {
      'seed-market top-down': { writes: { 'market.json': { tam: 1, sam: 1, som: 1 } } },
      'seed-market check': {},
    },
  });

  const wrote = seedkit.run(h.ctx, h.org.id, {
    skill: 'market', command: 'top-down', values: {
      population: '71000000', 'population-source': 'APPA 2026',
      share: '10%', 'share-source': 'APPA 2026',
      spend: '1200', 'spend-source': 'APPA 2026', write: '1',
    },
  }).body;
  assert.deepEqual(wrote.wrote, ['market.json']);

  const checked = seedkit.run(h.ctx, h.org.id, { skill: 'market', command: 'check' }).body;
  assert.deepEqual(checked.wrote, [], 'checking a file is not writing it');
});

test('a tool whose answer is no has not refused, and is not shown as an error', () => {
  // The bug this test exists for: `dataroom check` reporting "0 of 25 items
  // present" exits non-zero, and the first version of this integration put it
  // on the page under a red banner reading "the tool refused". It had done its
  // job. The checklist saying no is the reason to run a checklist.
  const { ctx, org, db } = withRaise({
    scripted: { 'seed-dataroom check': NEGATIVE.empty_dataroom },
  });
  const res = seedkit.run(ctx, org.id, { skill: 'dataroom', command: 'check' });

  assert.equal(res.status, 200, 'a negative answer is still an answer');
  assert.equal(res.body.verdict, 'no');
  assert.equal(res.body.ok, true);
  assert.match(res.body.stdout, /0 of 25/);

  const actions = db.find('audit_log', { org_id: org.id }).map((r) => r.action);
  assert.ok(actions.includes('seed.run'), 'recorded as a run');
  assert.ok(!actions.includes('seed.run.refused'), 'and not as a refusal');
});

test('the verdict is read from the exit code and whether anything reached stderr', () => {
  // Not from the exit code alone: `closer.py` spends 1 on its errors while the
  // other ten use 2, so a code of 1 means "no" only when stderr is empty.
  assert.equal(verdictOf({ code: 0, stderr: '' }), 'yes');
  assert.equal(verdictOf({ code: 1, stderr: '' }), 'no');
  assert.equal(verdictOf({ code: 1, stderr: 'closer.py: nothing is waiting' }), 'refused');
  assert.equal(verdictOf({ code: 2, stderr: 'market.py: SOM exceeds SAM' }), 'refused');
  assert.equal(verdictOf({ code: 2, stderr: '' }), 'refused',
    'an exit of 2 is an error in nine of the eleven, whatever it printed');
});

test('a tool that refuses is a 409 with its own words, not a 500', () => {
  const { ctx, org, db } = withRaise({ scripted: { 'seed-market top-down': REFUSALS.som_exceeds_sam } });
  const res = seedkit.run(ctx, org.id, {
    skill: 'market', command: 'top-down', values: {
      population: '71000000', 'population-source': 'APPA 2026',
      share: '10%', 'share-source': 'assumption',
      spend: '1200', 'spend-source': 'assumption',
    },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.ok, false);
  assert.match(res.body.stderr, /larger than SAM/,
    "the tool's own explanation is what a page shows");

  const refused = db.find('audit_log', { org_id: org.id }).find((r) => r.action === 'seed.run.refused');
  assert.ok(refused, 'a refusal is recorded too — it is the interesting half');
});

test('with no runner, reading still works and running says why it cannot', () => {
  const { ctx, org } = withRaise({ runner: false });
  const o = seedkit.overview(ctx, org.id).body;
  assert.equal(o.availability.available, false);
  assert.equal(o.availability.why, 'no_runner');
  assert.match(o.availability.says, /Python/);
  expectRefusal(() => seedkit.run(ctx, org.id, { skill: 'model', command: 'run' }), 'no_runner', 502);
});

test('with no workspace configured, every read degrades and nothing throws', () => {
  const { db, org } = withRaise();
  const ctx = { ...ctxFor(db, 'owner-1', 'owner@example.com'), seedkit: null, seedWorkspaces: null };
  for (const call of [
    () => seedkit.overview(ctx, org.id),
    () => seedkit.listFiles(ctx, org.id),
    () => seedkit.importable(ctx, org.id),
    () => seedkit.outreachBatch(ctx, org.id),
    () => seedkit.describeSkill(ctx, org.id, 'model'),
  ]) {
    const res = call();
    assert.equal(res.status, 200);
    assert.equal(res.body.availability.why, 'no_workspace');
  }
});

// ══════════════════════════════════════════════════════ the files ══

test('a file the tools read as JSON is checked before it is written', () => {
  const { ctx, org } = withRaise();
  expectRefusal(() => seedkit.writeFile(ctx, org.id, 'assumptions.json', '{not json'),
    'not_json', 400);
  assert.equal(seedkit.writeFile(ctx, org.id, 'assumptions.json', '{"price": 25}').status, 201);
  assert.match(seedkit.readFile(ctx, org.id, 'assumptions.json').body.text, /"price": 25/);
});

test('a file that is not there says so, as a 404', () => {
  const { ctx, org } = withRaise();
  expectRefusal(() => seedkit.readFile(ctx, org.id, 'model.json'), 'no_such_file', 404);
});

test('writing and removing a file are both audited', () => {
  const { ctx, db, org } = withRaise();
  seedkit.writeFile(ctx, org.id, 'metrics.json', '{}');
  seedkit.removeFile(ctx, org.id, 'metrics.json');
  const actions = db.find('audit_log', { org_id: org.id }).map((r) => r.action);
  assert.ok(actions.includes('seed.file.written'));
  assert.ok(actions.includes('seed.file.removed'));
});

// ═══════════════════════════════════════════════════════ outreach ══

test('a reply that is not plainly a yes approves nothing', () => {
  for (const [reply, code] of [
    ['', 'no_approval'],
    ['maybe later', 'approval_declined'],
    ['no', 'approval_declined'],
    ['not yet', 'approval_declined'],
    ['hmm', 'approval_unclear'],
    ['yes but not the third one', 'approval_ambiguous'],
  ]) {
    expectRefusal(() => assertApprovalReply(reply), code, 400);
  }
  assert.equal(assertApprovalReply('Yes, send them'), 'Yes, send them');
});

test('a reply holding a yes and a no is refused rather than interpreted', () => {
  // Guessing which half was meant is the one mistake this whole path exists to
  // avoid, so it is its own refusal with its own code.
  const err = expectRefusal(() => assertApprovalReply('yes to Maya, no to the rest'),
    'approval_ambiguous', 400);
  assert.match(err.message, /both a yes and a no/);
});

test('a batch larger than the daily cap is refused', () => {
  expectRefusal(() => assertApprovalReply('yes', { count: OUTREACH_RULES.dailyCap + 1 }),
    'cap_exceeded', 400);
});

test('the opt-out line is checked on the bytes that would be sent', () => {
  assert.equal(carriesOptOut(`Hello.\n\n${OUTREACH_RULES.optOutLine}\n`), true);
  assert.equal(carriesOptOut('Hello. Reply if interested.'), false);
});

/** A pipeline and two drafts, as `closer.py draft` leaves them. */
function withDrafts(h, { optOut = true } = {}) {
  const ws = h.workspaces.for(h.org.id);
  ws.ensure();
  const body = (name) => `From: founder@example.com\r\nTo: ${name}@vc.example\r\nSubject: Leashly\r\n\r\n`
    + `Saw you led two pet-care seed rounds.\r\n\r\n${optOut ? OUTREACH_RULES.optOutLine : 'Thanks.'}\r\n`;
  ws.write('outreach/maya.eml', body('maya'));
  ws.write('outreach/sam.eml', body('sam'));
  ws.write('pipeline.json', JSON.stringify({
    investors: [
      {
        id: 'maya', name: 'Maya Chen', firm: 'Northlight', email: 'maya@vc.example', fit: 88,
        status: 'drafted', draft: { state: 'drafted', kind: 'intro', file: 'maya.eml' },
      },
      {
        id: 'sam', name: 'Sam Reed', firm: 'Foundry', email: 'sam@vc.example', fit: 71,
        status: 'drafted', draft: { state: 'drafted', kind: 'intro', file: 'sam.eml' },
      },
    ],
  }, null, 2));
}

test('the batch page reads the drafts and checks each one for an opt-out line itself', () => {
  const h = withRaise();
  withDrafts(h);
  const b = seedkit.outreachBatch(h.ctx, h.org.id).body;
  assert.equal(b.count, 2);
  assert.deepEqual(b.drafts.map((d) => d.optOut), [true, true]);
  assert.deepEqual(b.withoutOptOut, []);
  assert.match(b.drafts[0].text, /pet-care seed rounds/);
  assert.equal(b.sendingHappensElsewhere, true);
});

test('one draft without an opt-out line stops the whole batch', () => {
  const h = withRaise();
  withDrafts(h, { optOut: false });
  const b = seedkit.outreachBatch(h.ctx, h.org.id).body;
  assert.deepEqual(b.withoutOptOut, ['maya', 'sam']);
  expectRefusal(() => seedkit.approveOutreach(h.ctx, h.org.id, { batch: 'b1', reply: 'yes, send them' }),
    'draft_without_opt_out', 400);
});

test('an approval records the reply word for word, against the addresses it was for', () => {
  const h = withRaise();
  withDrafts(h);
  const res = seedkit.approveOutreach(h.ctx, h.org.id, {
    batch: 'a194', reply: 'Yes, send both of those',
  });
  assert.equal(res.body.approved, 2);
  assert.equal(res.body.sent, false);

  const row = h.db.find('audit_log', { org_id: h.org.id })
    .find((r) => r.action === 'seed.outreach.approved');
  assert.ok(row);
  const meta = JSON.parse(row.metadata);
  assert.equal(meta.reply, 'Yes, send both of those',
    'the question "what exactly did they say" has to be answerable in a year');
  assert.deepEqual(meta.recipients, ['maya@vc.example', 'sam@vc.example']);
  assert.equal(row.actor_id, 'owner-1');
});

test('the Closer refusing a stale batch id is a 409, and the refusal is still recorded', () => {
  const h = withRaise({ scripted: { 'seed-closer approve': REFUSALS.batch_changed } });
  withDrafts(h);
  const err = expectRefusal(
    () => seedkit.approveOutreach(h.ctx, h.org.id, { batch: 'b7f2', reply: 'yes' }),
    'approval_refused', 409);
  assert.match(err.message, /changed since it was shown/);

  const row = h.db.find('audit_log', { org_id: h.org.id })
    .find((r) => r.action === 'seed.outreach.approval_refused');
  assert.ok(row, 'an approval the tool refused is still a thing a person did');
});

test('a batch id that is not an id is refused before anything runs', () => {
  const h = withRaise();
  withDrafts(h);
  expectRefusal(() => seedkit.approveOutreach(h.ctx, h.org.id, { batch: '', reply: 'yes' }),
    'no_batch', 400);
  assert.equal(h.runner.calls.length, 0);
});

test('approving when nothing is waiting is refused', () => {
  const h = withRaise();
  expectRefusal(() => seedkit.approveOutreach(h.ctx, h.org.id, { batch: 'a1', reply: 'yes' }),
    'nothing_waiting', 400);
});

test('nothing is ever sent from here', () => {
  const h = withRaise();
  withDrafts(h);
  seedkit.outreachBatch(h.ctx, h.org.id);
  seedkit.approveOutreach(h.ctx, h.org.id, { batch: 'a194', reply: 'yes, go ahead' });
  seedkit.run(h.ctx, h.org.id, { skill: 'closer', command: 'draft' });
  seedkit.run(h.ctx, h.org.id, { skill: 'updates', command: 'write' });

  // The emailer is handed to this context and is untouched by every path that
  // could plausibly want it. RaiseRoom's sender is for account mail, and the
  // privacy policy says the provider never holds a counterparty's name.
  assert.deepEqual(h.sent, []);
  assert.equal(OUTREACH_RULES.SENDING_IS_NOT_HERE, true);
});

// ════════════════════════════════════════ into the fact store ══

/** A market sizing and a model, in the shape the tools write them. */
function withNumbers(h) {
  const ws = h.workspaces.for(h.org.id);
  ws.ensure();
  ws.write('market.json', JSON.stringify({
    created_by: 'seed-market', generated: '2026-10-26', method: 'top-down', currency: 'USD',
    tam: 8520000000, sam: 228000000, som: 22800000,
    inputs: [
      {
        name: 'US homes with a dog', value: 71000000, unit: 'homes', level: 'tam',
        kind: 'publication', source: 'APPA 2026 State of the Industry report',
      },
      {
        name: 'Share of dog homes that pay for walks', value: 10, unit: '%', level: 'tam',
        kind: 'assumption', source: 'assumption: the pilot survey',
      },
    ],
  }));
  ws.write('model.json', JSON.stringify({
    created_by: 'seed-model',
    summary: {
      currency: 'USD', start_month: '2027-01', revenue_y1: 467400, revenue_y3: 2993520,
      peak_burn: 82801, runway_months: 36, breakeven_month: 29, raise: 1500000,
    },
    unit_economics: { ltv_cac: 4.24, cac_payback_months: 3.37, contribution_per_order: 2.225 },
  }));
}

test('an assumption is never offered as a fact, and is listed with the reason', () => {
  const h = withRaise();
  withNumbers(h);
  const i = seedkit.importable(h.ctx, h.org.id).body;

  const refs = i.candidates.map((c) => c.ref);
  assert.ok(!refs.some((r) => r.startsWith('market.input.')),
    'the inputs themselves are not offered — only the three levels');

  const excluded = i.excluded.find((e) => /Share of dog homes/.test(e.label));
  assert.ok(excluded, 'an assumption appears in the excluded list rather than vanishing');
  assert.match(excluded.why, /assumption/);
});

test('a level resting on an assumption says so on its own row', () => {
  const h = withRaise();
  withNumbers(h);
  const tam = seedkit.importable(h.ctx, h.org.id).body.candidates.find((c) => c.ref === 'market.tam');
  assert.equal(tam.evidence, 'partly_assumed');
  assert.deepEqual(tam.assumptions.map((a) => a.name), ['Share of dog homes that pay for walks']);
  assert.deepEqual(tam.sources.map((s) => s.name), ['US homes with a dog']);
});

test("the model's figures are offered as computed, never as sourced", () => {
  const h = withRaise();
  withNumbers(h);
  const c = seedkit.importable(h.ctx, h.org.id).body.candidates;
  for (const ref of ['model.revenue_y1', 'model.runway_months', 'model.ltv_cac']) {
    assert.equal(c.find((x) => x.ref === ref).evidence, 'computed',
      'arithmetic over the founder’s own assumptions is true exactly as far as those are');
  }
});

test('a figure is imported as USER_ENTERED, with its provenance in the audit log', () => {
  const h = withRaise();
  withNumbers(h);
  const res = seedkit.importFacts(h.ctx, h.org.id, { refs: ['market.sam', 'model.revenue_y1'] });
  assert.equal(res.status, 201);
  assert.equal(res.body.count, 2);

  for (const fact of res.body.facts) {
    // There is no AI_GENERATED source and none is wanted: none of these figures
    // came from a model.
    assert.equal(fact.source, 'USER_ENTERED');
    assert.ok(Number.isFinite(fact.value_numeric));
  }

  const rows = h.db.find('audit_log', { org_id: h.org.id })
    .filter((r) => r.action === 'seed.fact.imported')
    .map((r) => JSON.parse(r.metadata));
  assert.equal(rows.length, 2);
  const sam = rows.find((m) => m.ref === 'market.sam');
  assert.equal(sam.file, 'market.json');
  assert.equal(sam.pointer, '/sam');
  assert.equal(sam.as_of, '2026-10-26');
});

test('the imported figure reaches the fact store the pages read', () => {
  const h = withRaise();
  withNumbers(h);
  seedkit.importFacts(h.ctx, h.org.id, { refs: ['model.raise_target'] });
  const fact = h.db.find('fact', { org_id: h.org.id }).find((f) => f.fact_key === 'model_raise_target');
  assert.ok(fact, 'the bridge writes a real row in the real table');
  assert.equal(fact.value_numeric, 1500000);
  assert.equal(fact.unit, 'USD');
});

test('nothing is imported by default, and there is no import-all', () => {
  const h = withRaise();
  withNumbers(h);
  expectRefusal(() => seedkit.importFacts(h.ctx, h.org.id, {}), 'nothing_chosen', 400);
  expectRefusal(() => seedkit.importFacts(h.ctx, h.org.id, { refs: [] }), 'nothing_chosen', 400);
  assert.equal(h.db.find('fact', { org_id: h.org.id }).length, 0);
});

test('a figure that has been rewritten since the page loaded is refused, not guessed at', () => {
  const h = withRaise();
  withNumbers(h);
  expectRefusal(() => seedkit.importFacts(h.ctx, h.org.id, { refs: ['market.tam', 'model.nonsense'] }),
    'no_such_figure', 409);
  assert.equal(h.db.find('fact', { org_id: h.org.id }).length, 0,
    'the whole import is refused, so half of it does not land');
});

test('one organisation cannot import another organisation’s figures', () => {
  const h = withRaise();
  withNumbers(h);
  const other = svc.createOrganisation(h.ownerCtx, { name: 'Elsewhere', path: 'RAISE' })
    .body.organisation;
  // Same user, same workspaces, different organisation: the second workspace is
  // empty, so there is nothing to import even though the first one is full.
  const i = seedkit.importable(h.ctx, other.id).body;
  assert.deepEqual(i.candidates, []);
});

// ════════════════════════════════════════ the eleven, end to end ══

test('the workflow advances as each skill writes what the next one reads', () => {
  // The order the README draws, driven by what the files say rather than by a
  // counter: scout -> market -> model -> plan -> deck.
  const h = withRaise({
    scripted: {
      'seed-scout compare': { writes: { 'competitors.json': { rover: 'fees' }, 'reviews/1.json': [] } },
      'seed-market top-down': { writes: { 'market.json': { tam: 1, sam: 1, som: 1 } } },
      'seed-model run': { writes: { 'model.json': { summary: {} }, 'model.csv': 'a,b\n' } },
      'seed-plan build': {
        writes: { 'config.json': { name: 'Leashly' }, 'plan.json': {}, 'plan.md': '# Plan' },
      },
      'seed-deck build': { writes: { 'deck.html': '<!doctype html><title>Deck</title>' } },
    },
  });

  const stageOf = (key) => seedkit.describeSkill(h.ctx, h.org.id, key).body.status;

  assert.equal(stageOf('deck').ready, false, 'the deck has nothing to build from yet');

  seedkit.run(h.ctx, h.org.id, {
    skill: 'scout', command: 'compare', values: { apps: 'rover\nwag', write: '1' },
  });
  assert.equal(stageOf('scout').done, true);

  seedkit.run(h.ctx, h.org.id, {
    skill: 'market', command: 'top-down', values: {
      population: '71000000', 'population-source': 'APPA 2026',
      share: '10%', 'share-source': 'APPA 2026',
      spend: '1200', 'spend-source': 'APPA 2026', write: '1',
    },
  });
  seedkit.run(h.ctx, h.org.id, { skill: 'model', command: 'run', values: { write: '1' } });

  // The planner reads all three of the above, and only now can it run.
  assert.equal(stageOf('plan').ready, true);
  assert.deepEqual(stageOf('plan').blockedBy, []);

  const built = seedkit.run(h.ctx, h.org.id, { skill: 'plan', command: 'build' });
  assert.ok(built.body.wrote.includes('plan.json'),
    'the response names the files that appeared, so a page can link to them');

  assert.equal(stageOf('deck').ready, true);
  seedkit.run(h.ctx, h.org.id, { skill: 'deck', command: 'build' });

  const o = seedkit.overview(h.ctx, h.org.id).body;
  assert.equal(o.started, true, 'config.json exists, so this workspace is about a company');
  const done = o.stages.flatMap((s) => s.skills).filter((s) => s.done).map((s) => s.key);
  for (const key of ['scout', 'market', 'model', 'plan', 'deck']) {
    assert.ok(done.includes(key), `${key} should be done`);
  }

  // And every file carries what kind of claim it holds, which is the property
  // this product cannot have a section without.
  for (const file of o.files.filter((f) => !f.directory)) {
    assert.ok(file.evidence, `${file.path} is shown without saying what kind of claim it holds`);
  }
});

test('every declared workspace file has a kind of claim and a description', () => {
  for (const f of WORKSPACE_FILES) {
    assert.ok(evidenceOf(f.path), `${f.path} has no evidence kind`);
    assert.ok(f.says && f.says.length > 10, `${f.path} is not described`);
  }
});

// ══════════════════════════════════════════════════════ the pages ══

/** A server, a signed-in founder, and a workspace. */
async function serve({ scripted = {}, runner = true } = {}) {
  const db = freshDb();
  const now = ctxFor(db, 'clock').now;
  const root = freshRoot();
  const workspaces = seedWorkspaces({ root });
  const seed = runner ? fakeSeedkitRunner({ scripted, workspaces }) : null;

  const app = createApp({
    db, now, secure: false, storage: fakeStorage(), legalDir: FIXTURE_LEGAL_DIR,
    seedkit: seed, seedWorkspaces: workspaces,
  });
  const server = createServer((req, res) => { app(req, res); });
  await new Promise((r) => { server.listen(0, r); });
  server.unref();
  const base = `http://127.0.0.1:${server.address().port}`;

  const sys = ctxFor(db, 'system');
  const user = auth.register(sys, { email: 'founder@example.com', password: 'a long enough passphrase' })
    .body.user;
  const session = auth.openSession(sys, user.id);
  const cookie = `rr_session=${session.token}`;

  const ctx = ctxFor(db, user.id, user.email);
  const org = svc.createOrganisation(ctx, { name: 'Leashly', path: 'RAISE' }).body.organisation;

  return {
    db, org, cookie, workspaces, runner: seed, csrf: session.csrf_token,
    get: (path) => fetch(`${base}${path}`, { headers: { cookie }, redirect: 'manual' }),
    post: (path, fields) => fetch(`${base}${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: session.csrf_token, ...fields }),
      redirect: 'manual',
    }),
    close: () => new Promise((r) => server.close(r)),
  };
}

test('the raise page lists all eleven, in stage order, with the rail entry', async () => {
  const app = await serve();
  try {
    const res = await app.get(`/org/${app.org.id}/raise`);
    assert.equal(res.status, 200);
    const html = await res.text();

    for (const skill of SEED_SKILLS) {
      assert.ok(html.includes(skill.title), `${skill.title} is not on the page`);
    }
    for (const stage of STAGES) assert.ok(html.includes(stage.label));
    assert.ok(html.includes(`/org/${app.org.id}/raise`), 'the rail links to this section');
    assert.ok(!html.includes('undefined') && !html.includes('NaN'));
  } finally { await app.close(); }
});

test('with no Python, the page says so in a sentence and still renders', async () => {
  const app = await serve({ runner: false });
  try {
    const res = await app.get(`/org/${app.org.id}/raise`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Python/);
    // The same thing the advisor and the translator do: the state is on the
    // page, not a button that fails when pressed.
    assert.ok(!html.includes('Find the competing apps'),
      'no run form is offered when nothing can be run');
  } finally { await app.close(); }
});

test('a skill page offers a form per command and names what it is waiting for', async () => {
  const app = await serve();
  try {
    const html = await (await app.get(`/org/${app.org.id}/raise/skill/deck`)).text();
    assert.match(html, /Pitch Deck Designer/);
    assert.match(html, /plan\.json/, 'it says which file it needs');
    assert.match(html, /Business Planner/, 'and which skill writes it');
    for (const cmd of ['build', 'outline', 'lint']) {
      assert.ok(html.includes(`value="${cmd}"`), `the ${cmd} form is missing`);
      // The form posts the real name and shows the plain one. Both have to be
      // on the page: the hidden field is what makes it work, and the label is
      // what makes it usable.
      assert.ok(html.includes(commandOf(skillByKey('deck'), cmd).does),
        `the ${cmd} form is there but is labelled with its internal name`);
    }
  } finally { await app.close(); }
});

test('a skill that does not exist is a 404', async () => {
  const app = await serve();
  try {
    const res = await app.get(`/org/${app.org.id}/raise/skill/nonsense`);
    assert.equal(res.status, 404);
  } finally { await app.close(); }
});

test('running a skill from the page shows the output and what it wrote', async () => {
  const app = await serve({
    scripted: {
      'seed-model run': {
        stdout: 'Break-even in month 29. Peak burn $82,801.',
        writes: { 'model.json': { summary: {} }, 'model.csv': 'a\n' },
      },
    },
  });
  try {
    const res = await app.post(`/org/${app.org.id}/raise/skill/model`, { command: 'run', write: '1' });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Break-even in month 29/, 'the output is the result, so it is shown');
    assert.match(html, /model\.json/);
    // And the exact argv, which the audit log also holds.
    assert.match(html, /run --write/);
    assert.deepEqual(app.runner.lastCall.argv, ['run', '--write']);
  } finally { await app.close(); }
});

test('a refused run answers 409 and prints the tool’s own explanation', async () => {
  const app = await serve({ scripted: { 'seed-model run': REFUSALS.missing_assumption } });
  try {
    const res = await app.post(`/org/${app.org.id}/raise/skill/model`, { command: 'run' });
    assert.equal(res.status, 409);
    assert.match(await res.text(), /none is invented/);
  } finally { await app.close(); }
});

test('a form that tries to set the workspace directory is refused', async () => {
  const app = await serve();
  try {
    const res = await app.post(`/org/${app.org.id}/raise/skill/scout`, {
      command: 'find', term: 'dog walking', dir: '/etc',
    });
    assert.equal(res.status, 400);
    assert.equal(app.runner.calls.length, 0, 'nothing was run');
  } finally { await app.close(); }
});

test('a file is readable, editable and downloads as an attachment', async () => {
  const app = await serve();
  try {
    const ws = app.workspaces.for(app.org.id);
    ws.ensure();
    ws.write('assumptions.json', '{"price": 25}');

    const view = await app.get(`/org/${app.org.id}/raise/file?path=assumptions.json`);
    assert.equal(view.status, 200);
    assert.match(await view.text(), /&quot;price&quot;: 25/);

    const saved = await app.post(`/org/${app.org.id}/raise/file`, {
      path: 'assumptions.json', text: '{"price": 30}',
    });
    assert.equal(saved.status, 303);
    assert.match(ws.read('assumptions.json').toString(), /30/);

    const down = await app.get(`/org/${app.org.id}/raise/file/download?path=assumptions.json`);
    assert.equal(down.status, 200);
    assert.match(down.headers.get('content-disposition') ?? '', /attachment/);
  } finally { await app.close(); }
});

test('the deck downloads rather than rendering inside this application', async () => {
  const app = await serve();
  try {
    const ws = app.workspaces.for(app.org.id);
    ws.ensure();
    ws.write('deck.html', '<!doctype html><title>Deck</title><script>alert(1)</script>');

    const res = await app.get(`/org/${app.org.id}/raise/file/download?path=deck.html`);
    assert.equal(res.status, 200);
    // A whole HTML document built by a vendored tool from the founder's own
    // text, served inside this origin, would run as this application.
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.match(res.headers.get('content-disposition') ?? '', /attachment/);
  } finally { await app.close(); }
});

test('a path that escapes the workspace is refused by the page too', async () => {
  const app = await serve();
  try {
    const res = await app.get(
      `/org/${app.org.id}/raise/file?path=${encodeURIComponent('../../../etc/passwd')}`);
    assert.equal(res.status, 400);
  } finally { await app.close(); }
});

test('the outreach page says nothing is sent, before it shows a draft', async () => {
  const app = await serve();
  try {
    const html = await (await app.get(`/org/${app.org.id}/raise/outreach`)).text();
    assert.match(html, /does not send investor email/);
    assert.ok(html.includes(String(OUTREACH_RULES.dailyCap)), 'the daily cap is stated');
    assert.match(html, /Never, by anything here/);
  } finally { await app.close(); }
});

test('the figures page shows what is offered and what is held back', async () => {
  const app = await serve();
  try {
    const ws = app.workspaces.for(app.org.id);
    ws.ensure();
    ws.write('market.json', JSON.stringify({
      currency: 'USD', generated: '2026-10-26', tam: 8520000000, sam: 228000000, som: 22800000,
      inputs: [
        { name: 'US homes with a dog', value: 71000000, level: 'tam', kind: 'publication', source: 'APPA 2026' },
        { name: 'A guess about share', value: 10, level: 'tam', kind: 'assumption', source: 'assumption: a guess' },
      ],
    }));

    const html = await (await app.get(`/org/${app.org.id}/raise/figures`)).text();
    assert.match(html, /Total market \(TAM\)/);
    assert.match(html, /A guess about share/, 'what is held back is named');
    assert.match(html, /Not offered, and why/);
    assert.match(html, /APPA 2026/, 'the source travels with the figure');
  } finally { await app.close(); }
});

test('ticking a figure and submitting puts it in the fact store', async () => {
  const app = await serve();
  try {
    const ws = app.workspaces.for(app.org.id);
    ws.ensure();
    ws.write('model.json', JSON.stringify({
      summary: { currency: 'USD', revenue_y1: 467400, start_month: '2027-01' },
    }));

    const res = await app.post(`/org/${app.org.id}/raise/figures`, { refs: 'model.revenue_y1' });
    assert.equal(res.status, 201);
    assert.match(await res.text(), /Revenue, year 1/);

    const fact = app.db.find('fact', { org_id: app.org.id })[0];
    assert.equal(fact.fact_key, 'model_revenue_y1');
    assert.equal(fact.source, 'USER_ENTERED');
  } finally { await app.close(); }
});

test('every page of this section escapes what a tool printed', async () => {
  const app = await serve({
    scripted: { 'seed-model funds': { stdout: '<script>alert(1)</script> & "quoted"' } },
  });
  try {
    const html = await (await app.post(`/org/${app.org.id}/raise/skill/model`, { command: 'funds' })).text();
    assert.ok(!html.includes('<script>alert(1)</script>'),
      "a tool's output is text, and reaches the page as text");
    assert.match(html, /&lt;script&gt;/);
  } finally { await app.close(); }
});

// ════════════════════════════════════ the child environment ══

test('no credential of this deployment reaches a tool', () => {
  const planted = {
    MODEL_API_KEY: 'sk-ant-secret',
    EMAIL_SERVER_TOKEN: 'postmark-secret',
    STORAGE_SECRET: 'hmac-secret',
    SESSION_SECRET: 'cookie-secret',
    BILLING_API_KEY: 'whop-secret',
    BILLING_WEBHOOK_SECRET: 'hook-secret',
    EMAIL_FROM: 'RaiseRoom <support@raiseroom.app>',
    DATABASE_FILE: '/data/raiseroom.db',
    STORAGE_DIR: '/data/objects',
    SEED_DIR: '/data/seed',
    // Not on the list, and caught by shape instead. This is the case the list
    // cannot cover: a variable somebody adds later without reading the note.
    SOME_FUTURE_API_TOKEN: 'later-secret',
    ANALYTICS_PRIVATE_KEY: 'later-secret-too',
  };
  const saved = {};
  for (const [k, v] of Object.entries(planted)) { saved[k] = process.env[k]; process.env[k] = v; }
  try {
    const env = childEnv();
    for (const name of Object.keys(planted)) {
      assert.ok(!(name in env), `${name} reached the child environment`);
    }
    // And no value of any of them survived under another name.
    for (const value of Object.values(env)) {
      assert.ok(!String(value).includes('secret'),
        'a credential reached the child under a name nobody checked');
    }
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('the environment a tool does get is enough for an interpreter to start', () => {
  // The correction this replaced: an allow-list of PATH, SystemRoot, windir,
  // TEMP and LANG, which starved the Windows install-manager shim of
  // LOCALAPPDATA and made all eleven tools look broken. What an interpreter
  // needs is somebody else's business; what we withhold is ours.
  const env = childEnv();
  assert.ok(env.PATH || env.Path, 'a child with no PATH cannot find anything');
  assert.equal(env.PYTHONPATH, '', 'nothing on the host decides what `import json` means');
  assert.equal(env.PYTHONDONTWRITEBYTECODE, '1');
  // Every variable this process holds that is not ours and not secret-shaped.
  const inherited = Object.keys(process.env)
    .filter((k) => !WITHHELD.includes(k) && !SECRETISH.test(k));
  for (const name of inherited) assert.ok(name in env, `${name} was dropped for no stated reason`);
});

test('what the caller explicitly allows is added last, and nothing else is', () => {
  const env = childEnv({ SEC_USER_AGENT: 'A Founder founder@example.com' });
  assert.equal(env.SEC_USER_AGENT, 'A Founder founder@example.com');

  // And it is NOT inherited: it is a real person's name and address, so the
  // ten skills that do not call EDGAR never see it. Handed in explicitly by
  // the caller, or absent.
  const planted = process.env.SEC_USER_AGENT;
  process.env.SEC_USER_AGENT = 'Somebody Real somebody@example.com';
  try {
    assert.equal(childEnv().SEC_USER_AGENT, undefined,
      'a tool that was not handed it must not pick it up from the environment');
  } finally {
    if (planted === undefined) delete process.env.SEC_USER_AGENT;
    else process.env.SEC_USER_AGENT = planted;
  }
});

test('the withheld list names only configuration this product actually reads', () => {
  // If a name here is not in .env.example or read in boot.js/server.mjs, then
  // either the list is stale or the configuration surface grew somewhere else
  // — and the second is the one worth knowing about.
  const sources = [
    readFileSync(join(here, '..', '.env.example'), 'utf8'),
    readFileSync(join(here, '..', 'src', 'web', 'boot.js'), 'utf8'),
    readFileSync(join(here, '..', 'server.mjs'), 'utf8'),
  ].join('\n');
  for (const name of WITHHELD) {
    assert.match(sources, new RegExp(name),
      `${name} is withheld from Seed tools but is read nowhere in this product`);
  }
});
