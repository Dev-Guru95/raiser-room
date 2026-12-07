/**
 * The Seed toolkit surface.
 *
 * The same shape as every other service module here: `(ctx, orgId, input)` in,
 * `{ status, body }` out, no Request and no Response, membership resolved
 * before any row or any file is touched. What is different is that the thing
 * being authorised is a directory on disk and a process, rather than a table.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * THE INVARIANT, in one sentence:
 *   resolve the caller's membership for :orgId FIRST, authorise, and only then
 *   resolve the workspace — and the workspace is resolved from the organisation
 *   id, never from anything in the request.
 *
 * That last clause is the whole of the isolation story. There is no parameter
 * by which a caller names a directory. `--dir` is refused as a declared
 * argument in `src/domain/seedkit.js`, it is appended by the runner in
 * `src/seedkit/python.js`, and the value it is appended from comes from
 * `workspaces.for(orgId)` below. Three files, one path, no branch.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHY RUNNING ANYTHING NEEDS `write` AND NOT A PER-COMMAND RULE
 *
 * Several of the thirty-odd commands only print. It would be possible to let a
 * VIEWER run those, and it would be wrong: whether a command writes is a
 * property of the vendored tool, which this repository has promised not to
 * edit, so the rule would be a list here that upstream can falsify in a patch
 * release. A list that is right today and wrong after a `git pull` is worse
 * than a rule that is blunt and stays true. So: reading the workspace is
 * `read`, running anything is `write`, and approving outreach is `own`.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHAT IS DELIBERATELY NOT HERE
 *
 * Sending. `approveOutreach` records a person's consent and hands back the
 * approved messages as files. It does not call `ctx.emailer`, and the reason is
 * in `OUTREACH_RULES.SENDING_IS_NOT_HERE`: that emailer is a transactional
 * sender for account mail, the privacy policy says the email provider never
 * holds a counterparty's name, and investor outreach has to leave from the
 * founder's own address or it reads as bulk. A Send button here would break a
 * published sentence to save a founder one copy and paste.
 */

import { authorise, AccessError } from '../domain/access.js';
import { buildFact, confirmationStamp } from '../domain/facts.js';
import {
  SEED_SKILLS, STAGES, WORKSPACE_FILES, OUTREACH_RULES, SeedkitError,
  skillByKey, commandOf, buildArgv, workflowStatus, nextStep, evidenceOf,
  assertWorkspacePath, assertApprovalReply, carriesOptOut, IMPORTABLE_FILES,
} from '../domain/seedkit.js';
import { assertRunner } from '../seedkit/interface.js';
import * as usage from './usage.js';

const ok = (body, status = 200) => ({ status, body });

/** Every mutation writes an audit row. No exceptions. */
function audit(ctx, orgId, action, targetType, targetId, metadata) {
  ctx.db.insert('audit_log', {
    org_id: orgId, actor_id: ctx.auth.userId, action,
    target_type: targetType, target_id: targetId,
    metadata: metadata ? JSON.stringify(metadata) : null,
    created_at: ctx.now(),
  });
}

const membershipOf = (ctx, orgId) => ctx.db.findOne('membership', { org_id: orgId, user_id: ctx.auth.userId });

/**
 * Whether this deployment can run the toolkit at all, and why not.
 *
 * Two separate absences, said separately, because they are fixed by different
 * people. No workspace root is a configuration the operator sets; no runner is
 * a Python the host does not have. A page that collapsed them into "not
 * available" would send the wrong person looking.
 */
export function availability(ctx) {
  if (!ctx.seedWorkspaces) {
    return {
      available: false,
      why: 'no_workspace',
      says: 'The Seed workspace directory is not configured on this deployment, so there is nowhere '
        + 'for the eleven skills to keep what they write. SEED_DIR sets it.',
    };
  }
  if (!ctx.seedkit) {
    return {
      available: false,
      why: 'no_runner',
      says: 'The eleven Seed skills are tools written in Python, and this host has no Python 3.8 or '
        + 'later on it, so none of them can be run from here. Everything already in the workspace '
        + 'is still readable below.',
    };
  }
  return { available: true, why: null, says: null, runner: ctx.seedkit.id };
}

/** The workspace, or a refusal naming which half is missing. */
function workspaceFor(ctx, orgId) {
  const state = availability(ctx);
  if (!ctx.seedWorkspaces) throw new SeedkitError(state.why, state.says, 503);
  return ctx.seedWorkspaces.for(orgId);
}

// ───────────────────────────────────────────────────────────── the surface ──

/**
 * Everything a founder needs to see the state of their raise.
 *
 * One call, because the page is one page: the eleven in order, grouped by
 * stage, each with what it is waiting on and what it has written, plus the
 * files themselves. The alternative — a call per skill — would be eleven
 * membership lookups and eleven directory walks for one page.
 */
export function overview(ctx, orgId) {
  authorise(membershipOf(ctx, orgId), 'read');
  const state = availability(ctx);

  const files = ctx.seedWorkspaces ? workspaceFor(ctx, orgId).list() : [];
  const present = new Set(files.map((f) => f.path));
  const status = new Map(workflowStatus(present).map((s) => [s.key, s]));

  return ok({
    availability: state,
    started: present.has('config.json'),
    next: nextStep(present),
    stages: STAGES.map((stage) => ({
      ...stage,
      skills: SEED_SKILLS.filter((s) => s.stage === stage.key).map((skill) => ({
        key: skill.key,
        n: skill.n,
        title: skill.title,
        says: skill.says,
        network: skill.network,
        sends: skill.sends === true,
        reads: skill.reads,
        writes: skill.writes,
        ...status.get(skill.key),
      })),
    })),
    files: files.map((f) => ({
      ...f,
      evidence: evidenceOf(f.path) ?? evidenceOf(`${f.path.split('/')[0]}/`),
      says: WORKSPACE_FILES.find((w) => w.path === f.path)?.says
        ?? WORKSPACE_FILES.find((w) => w.path === `${f.path.split('/')[0]}/`)?.says
        ?? null,
    })),
    legend: WORKSPACE_FILES,
  });
}

/** One skill, its commands, and what it is waiting on. */
export function describeSkill(ctx, orgId, key) {
  authorise(membershipOf(ctx, orgId), 'read');
  const skill = skillByKey(key);
  const present = ctx.seedWorkspaces ? workspaceFor(ctx, orgId).present() : new Set();
  const status = workflowStatus(present).find((s) => s.key === skill.key);

  return ok({
    availability: availability(ctx),
    skill,
    status,
    // The files it reads, with whether each is there, so the page can say
    // "waiting on market.json" next to a link to the skill that writes it.
    inputs: skill.reads.map((path) => ({
      path,
      present: present.has(path),
      writtenBy: SEED_SKILLS.find((s) => s.writes.includes(path))?.key ?? null,
      says: WORKSPACE_FILES.find((w) => w.path === path)?.says ?? null,
    })),
  });
}

/**
 * Run one command of one skill.
 *
 * The argv is built from the catalogue, never from the request's own keys, and
 * the run is recorded whether it succeeded or was refused — a refusal is the
 * interesting half, because it is where a founder learns their SOM is bigger
 * than their SAM.
 */
export function run(ctx, orgId, input = {}) {
  authorise(membershipOf(ctx, orgId), 'write');
  const runner = assertRunner(ctx.seedkit ?? null);
  const skill = skillByKey(input.skill);
  const command = commandOf(skill, input.command);

  // Built before the workspace is touched. A form with a bad figure in it
  // should not have created a directory.
  const argv = buildArgv(skill, command.name, input.values ?? {});

  const ws = workspaceFor(ctx, orgId);
  ws.ensure();

  // Taken before the run, so `wrote` below can name what this run actually
  // changed rather than which of the skill's declared outputs happen to exist.
  // The first version did the latter, and `market check` — which writes
  // nothing — reported "wrote: market.json" because the file was already
  // there. In a product whose whole claim is that you can tell where a figure
  // came from, a run that overstates what it touched is the wrong kind of
  // wrong.
  const before = fingerprint(ws);

  const started = Date.now();
  let result;
  try {
    result = runner.run({
      skill: skill.skill,
      tool: skill.tool,
      argv,
      dir: ws.dir,
      env: toolEnv(ctx, skill),
      orgId,
    });
  } catch (err) {
    audit(ctx, orgId, 'seed.run.failed', 'seed_skill', skill.key, {
      command: command.name, argv, runner: runner.id, error: err.code ?? 'unknown',
    });
    usage.record(ctx, orgId, 'SEED_SKILL_RUN', { outcome: 'FAILED', ms: Date.now() - started });
    throw err;
  }

  // The argv is recorded in full. It holds what the founder typed, which is
  // the only way a figure that appears in a model six weeks later can be
  // traced back to the moment somebody chose it.
  //
  // A tool that answered no is recorded as a run, not as a refusal: "0 of 25
  // data-room items are present" is the checklist working. See `verdictOf` in
  // `src/seedkit/interface.js`, which is where that distinction lives.
  audit(ctx, orgId, result.verdict === 'refused' ? 'seed.run.refused' : 'seed.run',
    'seed_skill', skill.key, {
      command: command.name, argv, runner: runner.id,
      code: result.code, verdict: result.verdict, ms: result.ms,
    });
  usage.record(ctx, orgId, 'SEED_SKILL_RUN', {
    outcome: result.verdict === 'refused' ? 'REFUSED' : 'DONE', ms: result.ms,
  });

  const after = fingerprint(ws);

  return ok({
    skill: skill.key,
    command: command.name,
    argv,
    ok: result.ok,
    verdict: result.verdict,
    code: result.code,
    stdout: result.stdout,
    stderr: result.stderr,
    json: result.json,
    ms: result.ms,
    truncated: result.truncated,
    // What is in the workspace afterwards, so a page can show a link to the
    // file that just appeared without a second request.
    // What changed, in this run. Not restricted to the skill's declared
    // outputs: a tool that writes somewhere the catalogue did not predict is
    // exactly the thing worth showing rather than hiding.
    wrote: changedBetween(before, after),
    // 200 for yes and for no. 409 only when the tool would not do it: a status
    // is about whether the request was answerable, and "the answer is no" is an
    // answer.
  }, result.verdict === 'refused' ? 409 : 200);
}

/**
 * Every file in the workspace, as path → size and modification time.
 *
 * Size as well as time, because a filesystem's modification time can have a
 * resolution of a whole second and a tool can rewrite a file faster than that.
 * Two different sizes are a change whatever the clock says; identical size and
 * identical time within the same second is the one case this misses, and it
 * misses it in the direction of saying nothing changed.
 */
function fingerprint(ws) {
  const out = new Map();
  for (const f of ws.list()) {
    // Directories are in it too, with no mark of their own: a folder that
    // appears is a change, and `dataroom init` does nothing else — it creates
    // nine empty folders, which is the whole of its job and was invisible
    // while this skipped them.
    out.set(f.path, f.directory ? 'dir' : `${f.bytes}:${f.changed ?? ''}`);
  }
  return out;
}

/** The paths that appeared or changed, sorted. */
function changedBetween(before, after) {
  const out = [];
  for (const [path, mark] of after) {
    if (before.get(path) !== mark) out.push(path);
  }
  return out.sort();
}

/**
 * The environment one tool may see.
 *
 * Nothing by default. `SEC_USER_AGENT` only for the one skill that needs it,
 * and only because EDGAR requires every automated caller to say who is asking
 * — it is a name and an address published on every request, not a credential.
 * Passing it to the other ten would be passing a contact detail to ten
 * processes that have no use for it.
 */
function toolEnv(ctx, skill) {
  if (skill.key !== 'investors') return {};
  const ua = process.env.SEC_USER_AGENT;
  return ua ? { SEC_USER_AGENT: ua } : {};
}

// ────────────────────────────────────────────────────────────── the files ──

/**
 * The files, or an empty list and the reason there are none.
 *
 * Reads degrade; writes refuse. A deployment with no workspace configured
 * should still render every page of this section with a sentence saying so —
 * the same thing the advisor and the translator do — rather than answering a
 * page request with a 503. Running anything still refuses, loudly, in `run`.
 */
export function listFiles(ctx, orgId) {
  authorise(membershipOf(ctx, orgId), 'read');
  const state = availability(ctx);
  if (!ctx.seedWorkspaces) return ok({ availability: state, files: [] });
  const ws = workspaceFor(ctx, orgId);
  return ok({
    availability: state,
    files: ws.list().map((f) => ({ ...f, evidence: evidenceOf(f.path) })),
  });
}

/**
 * One file's contents.
 *
 * Capped, and the cap is reported rather than hidden: `reviews/<id>.json` is
 * megabytes of other people's sentences, and a page that silently showed the
 * first half of a JSON document would be a page showing something that does
 * not parse while looking like something that does.
 */
export function readFile(ctx, orgId, path) {
  authorise(membershipOf(ctx, orgId), 'read');
  assertWorkspacePath(path);
  const ws = workspaceFor(ctx, orgId);
  const read = ws.readText(path);
  if (read === null) {
    throw new SeedkitError('no_such_file', `There is no ${path} in this workspace yet.`, 404);
  }
  return ok({
    path,
    text: read.text,
    bytes: read.bytes,
    truncated: read.truncated,
    evidence: evidenceOf(path),
    says: WORKSPACE_FILES.find((w) => w.path === path)?.says ?? null,
  });
}

/**
 * Put a file into the workspace.
 *
 * The toolkit's own design is that a founder can open a file, edit it and put
 * it back — `assumptions.json` and `metrics.json` are meant to be edited by
 * hand, and `terms scan` needs a term sheet to read. So this exists, and it is
 * the one place where something a user typed becomes a file a Python process
 * will open.
 *
 * Which is why it writes text and not bytes, and why there is no upload path
 * here: the workspace is where tools read from, and a product that let an
 * arbitrary binary be placed where a tool will open it has a different security
 * story than one where every byte in there is either a tool's own output or
 * something a person typed into a textarea. A signed set of accounts belongs in
 * the data room, behind `src/storage/`, which is built for it.
 */
export function writeFile(ctx, orgId, path, text) {
  authorise(membershipOf(ctx, orgId), 'write');
  assertWorkspacePath(path);
  const ws = workspaceFor(ctx, orgId);
  ws.ensure();

  const body = String(text ?? '');

  // A file the toolkit declares as JSON is parsed before it is written. A
  // malformed `assumptions.json` is a tool that refuses on the next run with a
  // Python traceback, and the moment to say so is while the person who typed it
  // is still looking at it.
  if (path.endsWith('.json')) {
    try { JSON.parse(body); } catch (err) {
      throw new SeedkitError('not_json', `That is not valid JSON: ${err.message}`);
    }
  }

  const written = ws.write(path, body);
  audit(ctx, orgId, 'seed.file.written', 'seed_file', path, { bytes: written.bytes });
  return ok({ ...written, evidence: evidenceOf(path) }, 201);
}

export function removeFile(ctx, orgId, path) {
  authorise(membershipOf(ctx, orgId), 'write');
  assertWorkspacePath(path);
  const ws = workspaceFor(ctx, orgId);
  ws.remove(path);
  audit(ctx, orgId, 'seed.file.removed', 'seed_file', path, null);
  return ok({ removed: path });
}

// ─────────────────────────────────────────────────────────────── outreach ──

/**
 * The batch waiting for a yes, with every safeguard checked here as well.
 *
 * `closer.py batch` is the source of truth and the page shows what it printed.
 * What this adds is the product's own reading of the same files, so that the
 * page can state the three things a person is actually consenting to — how many
 * emails, to whom, and that each one carries an opt-out line — without
 * depending on a tool's output format to say them.
 */
export function outreachBatch(ctx, orgId) {
  authorise(membershipOf(ctx, orgId), 'read');
  const state = availability(ctx);

  const ws = ctx.seedWorkspaces ? workspaceFor(ctx, orgId) : null;
  const pipeline = ws ? readJson(ws, 'pipeline.json') : null;

  const investors = Array.isArray(pipeline?.investors) ? pipeline.investors : [];
  const waiting = investors.filter((r) => r?.draft?.state === 'drafted');
  const approved = investors.filter((r) => r?.draft?.state === 'approved');

  const drafts = waiting.map((r) => {
    const file = r.draft?.file ? `outreach/${String(r.draft.file).replace(/^outreach\//, '')}` : null;
    let text = null;
    if (file && ws) {
      try { text = ws.readText(file, { maxBytes: 64 * 1024 })?.text ?? null; } catch { text = null; }
    }
    return {
      id: r.id ?? null,
      name: r.name ?? null,
      firm: r.firm ?? null,
      email: r.email ?? null,
      fit: r.fit ?? null,
      kind: r.draft?.kind ?? null,
      file,
      text,
      // Checked by this product, on the bytes that would be sent, rather than
      // taken on trust from the tool that wrote them.
      optOut: text ? carriesOptOut(text) : null,
    };
  });

  return ok({
    availability: state,
    rules: OUTREACH_RULES,
    // Never sent from here, and the page says so rather than implying a Send
    // button is missing. See the note at the top of this file.
    sendingHappensElsewhere: true,
    drafts,
    count: drafts.length,
    withoutOptOut: drafts.filter((d) => d.optOut === false).map((d) => d.id),
    approvedWaiting: approved.map((r) => ({
      id: r.id ?? null, name: r.name ?? null, email: r.email ?? null,
      file: r.draft?.file ?? null, approvedOn: r.draft?.approved_on ?? null,
    })),
    funnel: countStates(investors),
  });
}

/**
 * Record a yes for one batch.
 *
 * Three gates, and all three have to pass:
 *
 *   1. `assertApprovalReply` — what the person typed reads as a yes, in this
 *      product, before anything is run. A reply holding both a yes and a no is
 *      refused rather than interpreted.
 *   2. The batch id — `closer.py approve` refuses an id that is not the batch
 *      waiting now, so a batch that changed between being shown and being
 *      approved cannot be approved. This is the gate that makes consent mean
 *      something specific rather than general.
 *   3. The opt-out line — checked on the bytes, here, and a draft missing it
 *      stops the whole batch. Upstream refuses this too; a cold email without
 *      a way out is the one failure that is somebody else's problem rather than
 *      the founder's.
 *
 * The reply is stored word for word in the audit row. Not a boolean: the
 * question "who approved this and what exactly did they say" has to be
 * answerable in a year, by somebody reading a log, about an email a stranger
 * received.
 */
export function approveOutreach(ctx, orgId, input = {}) {
  // `own`, not `write`. Everything else the toolkit does is reversible by
  // deleting a file. This is the one act that ends with a message in somebody
  // else's inbox, so it sits with whoever the company belongs to.
  authorise(membershipOf(ctx, orgId), 'own');
  const runner = assertRunner(ctx.seedkit ?? null);

  const batch = String(input.batch ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(batch)) {
    throw new SeedkitError('no_batch',
      'An approval names the batch it is for. Show the batch again and approve that one.');
  }

  const current = outreachBatch(ctx, orgId).body;
  if (!current.count) {
    throw new SeedkitError('nothing_waiting',
      'Nothing is waiting for a yes. Draft a batch first.');
  }
  if (current.withoutOptOut.length) {
    throw new SeedkitError('draft_without_opt_out',
      `${current.withoutOptOut.length} of these drafts has no opt-out line, so the batch was not `
      + 'approved. Draft them again — every cold email carries a way to stop it.');
  }

  const reply = assertApprovalReply(input.reply, { count: current.count });

  const skill = skillByKey('closer');
  const ws = workspaceFor(ctx, orgId);
  const argv = ['approve', '--batch', batch, '--reply', reply];

  const result = runner.run({
    skill: skill.skill, tool: skill.tool, argv, dir: ws.dir, env: {}, orgId,
  });

  // Recorded before the outcome is known to the caller, and recorded either
  // way. An approval that the tool refused is still a thing a person did, and
  // the refused ones are what a dispute would be about.
  audit(ctx, orgId, result.verdict === 'yes'
    ? 'seed.outreach.approved' : 'seed.outreach.approval_refused',
    'seed_outreach', batch, {
      reply,
      count: current.count,
      recipients: current.drafts.map((d) => d.email).filter(Boolean),
      runner: runner.id,
      code: result.code,
    });
  usage.record(ctx, orgId, 'SEED_OUTREACH_APPROVED',
    { outcome: result.verdict === 'yes' ? 'DONE' : 'REFUSED' });

  if (result.verdict !== 'yes') {
    throw new SeedkitError('approval_refused',
      result.stderr.trim() || result.stdout.trim()
      || 'The batch was not approved, and nothing was sent.', 409);
  }

  return ok({
    batch,
    reply,
    approved: current.count,
    stdout: result.stdout,
    // Said again, at the end, because this is the response a page renders after
    // somebody has just typed the word yes.
    sent: false,
    nextStep: 'The approved messages are files in outreach/. They leave from the founder’s own '
      + 'mail, not from here.',
  });
}

const countStates = (investors) => {
  const out = {};
  for (const r of investors) {
    const state = r?.status ?? r?.draft?.state ?? 'none';
    out[state] = (out[state] ?? 0) + 1;
  }
  return out;
};

function readJson(ws, path) {
  try {
    const read = ws.readText(path, { maxBytes: 4 * 1024 * 1024 });
    if (!read || read.truncated) return null;
    return JSON.parse(read.text);
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────── into the fact store ──

/**
 * The figures in the workspace that the fact store could hold, and what each
 * one is.
 *
 * This is the bridge, and it is the only place the two halves of the product
 * touch. The reason it exists: RaiseRoom's claim is that every figure in a
 * generated document carries where it came from, and a deck built by
 * `seed-deck` from `seed-model` is a document full of figures that this
 * application cannot see. Leaving it that way would mean two products in one
 * repository, one of which quietly does not keep the other's promise.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHAT IS OFFERED, AND WHAT IS NEVER OFFERED
 *
 * Offered: the market size, with the source string the market sizer refused to
 * accept as vague, and the model's summary figures.
 *
 * Never offered: anything from `competitors.json` (facts about other companies,
 * which is not what this store is for), anything from `plan.md` or `deck.html`
 * (prose, and prose that quotes a figure is handled by `src/api/factlib.js`
 * already), and — the important one — every input the market sizer marked
 * `assumption` rather than `publication`.
 *
 * That last exclusion is the point of the whole function. `market.json` holds
 * both: the 71 million households came from a named report, the 10% share came
 * from the founder's guess, and the tool records which is which. A bridge that
 * imported both would put a guess into a store whose entire purpose is that
 * nothing in it is a guess. So an assumption is listed, labelled, and refused —
 * it appears in `excluded` with the reason, because a founder who cannot find
 * their number needs to be told why rather than left to wonder.
 *
 * Nothing is imported by this call. It reads.
 */
export function importable(ctx, orgId) {
  authorise(membershipOf(ctx, orgId), 'read');
  const state = availability(ctx);
  // A read, so it degrades rather than refusing — see `listFiles`.
  if (!ctx.seedWorkspaces) {
    return ok({ availability: state, from: IMPORTABLE_FILES, candidates: [], excluded: [], note: null });
  }
  const ws = workspaceFor(ctx, orgId);

  const candidates = [];
  const excluded = [];

  const market = readJson(ws, 'market.json');
  if (market) {
    const currency = typeof market.currency === 'string' ? market.currency : null;
    for (const [level, label] of [
      ['tam', 'Total market (TAM)'],
      ['sam', 'Market we can serve (SAM)'],
      ['som', 'Share we can win (SOM)'],
    ]) {
      const value = market[level];
      if (!Number.isFinite(value)) continue;

      // A level is as sourced as its least-sourced input. Stated plainly on the
      // row rather than averaged into a score: "two of its three inputs are
      // assumptions" is a sentence a founder can act on.
      const inputs = Array.isArray(market.inputs)
        ? market.inputs.filter((i) => i?.level === level || i?.level === 'context')
        : [];
      const assumed = inputs.filter((i) => i?.kind === 'assumption');
      const sourced = inputs.filter((i) => i?.kind !== 'assumption');

      candidates.push({
        ref: `market.${level}`,
        file: 'market.json',
        pointer: `/${level}`,
        factKey: `market_${level}`,
        label,
        value,
        unit: unitFor(currency),
        evidence: assumed.length ? 'partly_assumed' : 'sourced',
        sources: sourced.map((i) => ({ name: i.name, source: i.source })),
        assumptions: assumed.map((i) => ({ name: i.name, source: i.source })),
        method: market.method ?? null,
        asOf: market.generated ?? null,
      });
    }
    for (const i of (Array.isArray(market.inputs) ? market.inputs : [])) {
      if (i?.kind === 'assumption') {
        excluded.push({
          ref: `market.input.${i.name}`,
          file: 'market.json',
          label: i.name,
          value: i.value ?? null,
          why: 'The market sizer recorded this as an assumption rather than a sourced figure. The fact '
            + 'store holds figures with a source; an assumption belongs in the model’s inputs, where it '
            + 'is labelled as one.',
        });
      }
    }
  }

  const model = readJson(ws, 'model.json');
  const summary = model?.summary;
  if (summary) {
    const currency = typeof summary.currency === 'string' ? summary.currency : null;
    const rows = [
      ['revenue_y1', 'Revenue, year 1', summary.revenue_y1, unitFor(currency)],
      ['revenue_y2', 'Revenue, year 2', summary.revenue_y2, unitFor(currency)],
      ['revenue_y3', 'Revenue, year 3', summary.revenue_y3, unitFor(currency)],
      ['peak_burn', 'Peak monthly burn', summary.peak_burn, unitFor(currency)],
      ['runway_months', 'Runway', summary.runway_months, 'months'],
      ['breakeven_month', 'Breakeven month', summary.breakeven_month, 'months'],
      ['raise_target', 'The raise', summary.raise, unitFor(currency)],
    ];
    for (const [key, label, value, unit] of rows) {
      if (!Number.isFinite(value)) continue;
      candidates.push({
        ref: `model.${key}`,
        file: 'model.json',
        pointer: `/summary/${key}`,
        factKey: `model_${key}`,
        label,
        value,
        unit,
        // The honest word. Every one of these is arithmetic over assumptions
        // the founder supplied — true exactly as far as those are, and said so
        // on the row and in the audit trail.
        evidence: 'computed',
        sources: [],
        assumptions: [],
        method: 'seed-model, 36 months from assumptions.json',
        asOf: summary.start_month ?? null,
      });
    }
    const ue = model.unit_economics;
    if (ue) {
      for (const [key, label, value, unit] of [
        ['ltv_cac', 'LTV to CAC', ue.ltv_cac, 'ratio'],
        ['cac_payback_months', 'CAC payback', ue.cac_payback_months, 'months'],
        ['contribution_per_order', 'Contribution per order', ue.contribution_per_order, unitFor(currency)],
      ]) {
        if (!Number.isFinite(value)) continue;
        candidates.push({
          ref: `model.${key}`,
          file: 'model.json',
          pointer: `/unit_economics/${key}`,
          factKey: `model_${key}`,
          label,
          value,
          unit,
          evidence: 'computed',
          sources: [],
          assumptions: [],
          method: 'seed-model unit economics',
          asOf: summary.start_month ?? null,
        });
      }
    }
  }

  return ok({
    availability: state,
    from: IMPORTABLE_FILES,
    candidates,
    excluded,
    // Repeated on the response because a page showing a list of numbers next to
    // checkboxes is a page where this sentence has to be visible.
    note: 'A figure imported from here is recorded as USER_ENTERED — you are entering it, from a file '
      + 'you can read, having chosen it. The source string and the file it came from are written to the '
      + 'audit log with it. Nothing here is recorded as having come from a model: no figure in this '
      + 'product is.',
  });
}

const unitFor = (currency) => (['USD', 'EUR', 'GBP'].includes(currency) ? currency : null);

/**
 * Import the chosen figures as facts.
 *
 * Explicit, per figure, every time. There is no "import all", and that is not
 * an oversight: the whole value of this store is that a person looked at each
 * figure and decided it was true, and a button that imported forty numbers at
 * once would be a button that put forty numbers nobody read into the one place
 * that is supposed to hold only numbers somebody read.
 *
 * `USER_ENTERED` is the source, because that is what it is. The alternative
 * sources are all wrong and each in an instructive way: `DOCUMENT_EXTRACTED`
 * would claim an upload and a page number that do not exist; `USER_CONFIRMED`
 * means extracted-then-confirmed, which this is not; `CALCULATED` requires a
 * formula and input fact ids, and the inputs are in a JSON file rather than in
 * this store, so the formula would point at nothing. There is no
 * `AI_GENERATED`, and none is wanted — none of these figures came from a model.
 */
export function importFacts(ctx, orgId, input = {}) {
  authorise(membershipOf(ctx, orgId), 'write');

  const refs = Array.isArray(input.refs) ? input.refs.map(String) : [];
  if (!refs.length) {
    throw new SeedkitError('nothing_chosen',
      'Choose which figures to bring in. None is brought in by default.');
  }
  if (refs.length > 40) {
    throw new SeedkitError('too_many_chosen', 'Bring in at most forty figures at a time.');
  }

  const available = new Map(importable(ctx, orgId).body.candidates.map((c) => [c.ref, c]));
  const unknown = refs.filter((r) => !available.has(r));
  if (unknown.length) {
    throw new SeedkitError('no_such_figure',
      `The workspace has no figure called ${unknown[0]} any more. It may have been rewritten since `
      + 'this page was loaded. Load it again.', 409);
  }

  const now = ctx.now();
  const facts = [];

  for (const ref of refs) {
    const c = available.get(ref);

    const row = buildFact({
      fact_key: c.factKey,
      label: c.label,
      value_numeric: c.value,
      unit: c.unit,
      source: 'USER_ENTERED',
    });

    const fact = ctx.db.insert('fact', {
      org_id: orgId, ...row, ...confirmationStamp(row.source, ctx.auth.userId, now),
      superseded_by: null, created_by: ctx.auth.userId, created_at: now,
    });

    // The provenance the `fact` table has no column for. It goes in the audit
    // row, which is where this product's answer to "where did that number come
    // from" has always lived — and it holds the file, the pointer into it, the
    // sources the Seed tool recorded, and the assumptions it recorded, so the
    // question is answerable from the log alone.
    audit(ctx, orgId, 'seed.fact.imported', 'fact', fact.id, {
      ref: c.ref,
      file: c.file,
      pointer: c.pointer,
      evidence: c.evidence,
      method: c.method,
      sources: c.sources,
      assumptions: c.assumptions,
      as_of: c.asOf,
    });

    facts.push({ ...fact, imported_from: c.ref, evidence: c.evidence });
  }

  usage.record(ctx, orgId, 'SEED_FACTS_IMPORTED', { outcome: 'DONE' });

  return ok({ facts, count: facts.length }, 201);
}

/**
 * Whether the caller may do a thing, for showing or hiding a control.
 *
 * `AccessError` rather than a boolean everywhere else in this module, and a
 * boolean here, because a page needs to decide whether to render a form before
 * it knows whether anybody will submit it.
 */
export function may(ctx, orgId, need) {
  try {
    authorise(membershipOf(ctx, orgId), need);
    return true;
  } catch (err) {
    if (err instanceof AccessError) return false;
    throw err;
  }
}
