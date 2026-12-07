/**
 * The Seed toolkit, declared as data.
 *
 * Eleven skills that take a company from competitor research to a funded round
 * and then to the monthly update afterwards. The skills themselves — their
 * instructions and their Python tools — are vendored verbatim under
 * `.claude/skills/seed-*`, from `Jakeschincariol/seed-skill`, MIT. Nothing in
 * that directory is edited, which is the whole reason this file exists: the
 * product needs to know what the eleven are, what order they go in, what each
 * one reads and writes, and which of their arguments a web form may set — and
 * none of that can live in files we have promised not to touch.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHY A CATALOGUE AND NOT ELEVEN MODULES
 *
 * The same reason `src/domain/criteria.js` and `src/domain/artifacts.js` are
 * catalogues. A skill differs from its neighbour in its name, its order, its
 * inputs, its outputs and its arguments — not in its behaviour, which is the
 * runner's job. Eleven modules would be eleven copies of one function and one
 * place for the twelfth to be forgotten.
 *
 * Everything here is a pure function or frozen data. No filesystem, no process,
 * no database. `src/seedkit/` runs things; `src/api/seedkit.js` authorises them.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * THE RULE THIS FILE ENFORCES THAT THE TOOLS CANNOT
 *
 * A tool is handed an argv. If the product built that argv by joining strings a
 * user typed, then a user could type `--dir` and read another organisation's
 * workspace, or `--offline` and point a tool at a directory of their choosing.
 * So `buildArgv` is the only way an argv is ever made: it starts from the
 * declared arguments of one declared command, it refuses a name it does not
 * know, and it refuses a value that is not of the declared kind. `--dir` is
 * never user-settable — the caller supplies it, from the workspace it already
 * resolved for an organisation the caller already authorised.
 *
 * Every refusal here is a `SeedkitError` with a code, in the same shape as
 * `AccessError` and `FactError`, so a route renders it the same way.
 */

// ──────────────────────────────────────────────────────────────── refusals ──

export class SeedkitError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ─────────────────────────────────────────────────────────────── the stages ──

/**
 * The six stages of a raise, in the order they happen.
 *
 * Upstream's README draws the same order as four arrows; this splits it into
 * the groups a founder would recognise as separate weeks of work, because the
 * page is a list of eleven things and eleven undifferentiated things is a list
 * nobody reads to the bottom of.
 */
export const STAGES = Object.freeze([
  {
    key: 'RESEARCH',
    label: 'What is out there',
    says: 'The competitors and the size of the market, from public sources, with a link on every fact.',
  },
  {
    key: 'NUMBERS',
    label: 'The numbers',
    says: 'Thirty-six months of model, and the unit economics an investor will check first.',
  },
  {
    key: 'STORY',
    label: 'The story',
    says: 'The plan and the deck, with every figure on a slide traced back to a file.',
  },
  {
    key: 'OUTREACH',
    // Not "The raise": the page is called that, and a heading inside a page
    // that repeats the page's own title tells a reader nothing about where
    // they are in it.
    label: 'Approaching investors',
    says: 'Who to approach, the drafts to approach them with, and the questions they will ask.',
  },
  {
    key: 'DILIGENCE',
    label: 'When somebody says yes',
    says: 'Reading the paper, and having the documents ready before they are asked for.',
  },
  {
    key: 'AFTER',
    label: 'Every month',
    says: 'The update that keeps the people who said yes, and the people who said not yet.',
  },
]);

export const STAGE_KEYS = Object.freeze(STAGES.map((s) => s.key));

// ──────────────────────────────────────────────────────── argument kinds ──

/**
 * What a declared argument may hold, and how it is checked.
 *
 * `check` returns the string to put on the command line, or throws. It never
 * returns something it was not given: a kind that silently repaired its input
 * would mean a figure in a model that nobody typed.
 */
const KINDS = Object.freeze({
  text: {
    control: 'text',
    check(value, arg) {
      const text = String(value).trim();
      if (!text) throw new SeedkitError('blank_argument', `${arg.label} cannot be blank.`);
      if (text.length > 400) {
        throw new SeedkitError('argument_too_long', `${arg.label} cannot be longer than 400 characters.`);
      }
      // A newline in an argv entry is not an injection — argv is not a shell —
      // but it is a value that will be written into a JSON file and later read
      // back as one line, so it is refused where it is typed rather than
      // surviving into a file as something that does not round-trip.
      if (/[\r\n\0]/.test(text)) {
        throw new SeedkitError('argument_not_one_line', `${arg.label} must be a single line.`);
      }
      return text;
    },
  },
  number: {
    control: 'text',
    check(value, arg) {
      const text = String(value).trim();
      // Deliberately permissive about how a figure is written — `1500000`,
      // `$1.5M`, `750k` and `10%` are all shapes upstream's own parsers accept,
      // and re-implementing that parsing here to be stricter would mean two
      // readings of one number, which is the bug this product exists to stop.
      // What is checked is that it is a figure and not prose.
      if (!/^[-+]?[$£€]?[\d][\d,.]*\s*[kKmMbB%]?$/.test(text)) {
        throw new SeedkitError('not_a_figure',
          `${arg.label} must be a figure — 1500000, $1.5M, 750k or 10% are all fine.`);
      }
      return text;
    },
  },
  date: {
    control: 'date',
    check(value, arg) {
      const text = String(value).trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        throw new SeedkitError('not_a_date', `${arg.label} must be a date, as YYYY-MM-DD.`);
      }
      return text;
    },
  },
  month: {
    control: 'text',
    check(value, arg) {
      const text = String(value).trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) {
        throw new SeedkitError('not_a_month', `${arg.label} must be a month, as YYYY-MM.`);
      }
      return text;
    },
  },
  colour: {
    control: 'color',
    check(value, arg) {
      const text = String(value).trim();
      if (!/^#[0-9a-fA-F]{6}$/.test(text)) {
        throw new SeedkitError('not_a_colour', `${arg.label} must be a colour, as #RRGGBB.`);
      }
      return text;
    },
  },
  url: {
    control: 'url',
    check(value, arg) {
      const text = String(value).trim();
      // A source is allowed to be a named publication, or an assumption said
      // out loud, rather than a link — upstream's market sizer accepts all
      // three and refuses only vagueness. So a URL is only required to be a
      // good one when a URL was plainly meant, and "plainly meant" is `://`
      // and nothing else.
      //
      // The first version of this check tested for a scheme with
      // `/^[a-z][a-z0-9+.-]*:/`, which refused `assumption: four a month` —
      // the exact shape the toolkit's own worked example uses for an input
      // whose source is a stated guess. A check that rejects the documented
      // input is a check that is wrong, however well it reads.
      if (text.includes('://') && !/^https?:\/\/\S+$/i.test(text)) {
        throw new SeedkitError('not_a_source',
          `${arg.label} must be an http or https link, the name of the publication, or an assumption `
          + 'said out loud.');
      }
      return KINDS.text.check(text, arg);
    },
  },
  choice: {
    control: 'select',
    check(value, arg) {
      const text = String(value).trim();
      if (!arg.options.includes(text)) {
        throw new SeedkitError('not_an_option',
          `${arg.label} must be one of: ${arg.options.join(', ')}.`);
      }
      return text;
    },
  },
  count: {
    control: 'number',
    check(value, arg) {
      const n = Number(String(value).trim());
      if (!Number.isInteger(n)) throw new SeedkitError('not_a_count', `${arg.label} must be a whole number.`);
      const { min = 1, max = 500 } = arg;
      if (n < min || n > max) {
        throw new SeedkitError('out_of_range', `${arg.label} must be between ${min} and ${max}.`);
      }
      return String(n);
    },
  },
  /**
   * A path inside this organisation's own workspace.
   *
   * The only kind whose value names a file, and so the only one that could
   * escape. It is checked here and resolved by the workspace, which checks
   * again — see `assertWorkspacePath` and the note on it.
   */
  file: {
    control: 'text',
    check(value, arg) {
      const text = String(value).trim();
      if (!text) throw new SeedkitError('blank_argument', `${arg.label} cannot be blank.`);
      return assertWorkspacePath(text);
    },
  },
  /** Present or absent. Never a value. */
  flag: { control: 'checkbox', check: () => null },
});

export const KIND_NAMES = Object.freeze(Object.keys(KINDS));

// ─────────────────────────────────────────────────────────── the workspace ──

/**
 * The files the eleven write, and what kind of claim each one holds.
 *
 * `evidence` is the part that matters to this product, and it is the reason
 * this table exists rather than a plain list of filenames:
 *
 *   `sourced`     every figure in it carries a source the tool refused to
 *                 accept as vague — a URL or a named publication.
 *   `measured`    read from a public feed, and the file records which one and
 *                 when, so the same read can be done again.
 *   `computed`    arithmetic over inputs held elsewhere in the workspace.
 *                 True exactly as far as its inputs are.
 *   `stated`      what the founder said about their own company.
 *   `drafted`     written text awaiting a person's judgement. Never a fact.
 *
 * `/raise` prints this next to every file, and nothing generated by the toolkit
 * reaches the fact store without it — see `importable` and `src/api/seedkit.js`.
 * A product whose whole claim is provenance cannot grow a corner where
 * estimates and measurements look alike.
 */
export const WORKSPACE_FILES = Object.freeze([
  { path: 'config.json', evidence: 'stated', says: 'The company, the raise, and who is sending the outreach.' },
  { path: 'competitors.json', evidence: 'measured', says: "Each rival's weak point, counted from its own public reviews.", importable: true },
  { path: 'reviews/', evidence: 'measured', says: 'The reviews those counts were taken from, as fetched.' },
  { path: 'market.json', evidence: 'sourced', says: 'TAM, SAM and SOM, with a source on every input.', importable: true },
  { path: 'assumptions.json', evidence: 'stated', says: 'What the model is told: price, take rate, churn, hiring, the raise.' },
  { path: 'model.json', evidence: 'computed', says: 'Thirty-six months, the unit economics, runway and the breakeven month.', importable: true },
  { path: 'model.csv', evidence: 'computed', says: 'The same months, as a spreadsheet.' },
  { path: 'plan.json', evidence: 'computed', says: 'The nine sections with the other files’ numbers stitched in.' },
  { path: 'plan.md', evidence: 'drafted', says: 'The business plan, to read.' },
  { path: 'deck.html', evidence: 'drafted', says: 'Ten slides, self-contained, printable to PDF.' },
  { path: 'investors.json', evidence: 'sourced', says: 'The investor list, ranked by fit, with a link on every row.' },
  { path: 'formd.json', evidence: 'measured', says: 'Form D filings from SEC EDGAR: who in this space raised, how much, when.' },
  { path: 'pipeline.json', evidence: 'stated', says: 'Every conversation: drafted, approved, sent, replied, booked, closed.' },
  { path: 'outreach/', evidence: 'drafted', says: 'The emails, as files. Nothing here has been sent.' },
  { path: 'calls/', evidence: 'stated', says: 'Calendar invites written for booked calls.' },
  { path: 'coach/', evidence: 'drafted', says: 'The questions to expect, and the plan for the twenty minutes.' },
  { path: 'terms/', evidence: 'computed', says: 'Dilution arithmetic, and the clauses to ask a lawyer about.' },
  { path: 'dataroom/', evidence: 'stated', says: 'The nine folders, and an index of what is in them.' },
  { path: 'metrics.json', evidence: 'stated', says: 'The monthly numbers the update is written from.' },
  { path: 'updates/', evidence: 'drafted', says: 'One update a month. Nothing here has been sent.' },
]);

const FILE_BY_PATH = new Map(WORKSPACE_FILES.map((f) => [f.path, f]));

/** What kind of claim a workspace file holds, or null for one we do not declare. */
export const evidenceOf = (path) => FILE_BY_PATH.get(String(path ?? ''))?.evidence ?? null;

/** The files whose figures may be offered to the fact store. */
export const IMPORTABLE_FILES = Object.freeze(WORKSPACE_FILES.filter((f) => f.importable).map((f) => f.path));

/**
 * A path inside a workspace, checked.
 *
 * Deliberately the same discipline as `assertSafeKey` in
 * `src/storage/interface.js`, including the check on the decoded form, and for
 * the same reason: `..%2f` is the same attempt wearing a hat. It is a separate
 * function rather than a reuse because the two namespaces have different rules
 * — a storage key is opaque and may be any depth, a workspace path has to be
 * something a Python tool will open, so a backslash and a drive letter are
 * refused here where a storage driver would simply never see them.
 */
export function assertWorkspacePath(path) {
  const text = String(path ?? '');
  if (!text) throw new SeedkitError('blank_path', 'A workspace path cannot be empty.');
  if (text.length > 256) {
    throw new SeedkitError('path_too_long', 'A workspace path cannot be longer than 256 characters.');
  }
  if (text.includes('\\')) {
    throw new SeedkitError('path_not_relative', 'A workspace path uses forward slashes.');
  }
  if (text.startsWith('/') || /^[a-zA-Z]:/.test(text)) {
    throw new SeedkitError('path_not_relative', `"${text}" is not a path inside the workspace.`);
  }
  let decoded = text;
  try { decoded = decodeURIComponent(text); } catch { /* malformed escape; the raw form is still checked */ }
  for (const form of [text, decoded]) {
    if (form.includes('\0')) throw new SeedkitError('path_not_relative', 'A workspace path cannot contain a null byte.');
    if (form.split('/').some((part) => part === '..' || part === '.' || part === '')) {
      throw new SeedkitError('path_escapes', `"${text}" has a segment that leaves the workspace.`);
    }
    // A leading dash would be read by a Python tool as an option rather than a
    // filename. argparse's `--` would fix it; refusing it is simpler and costs
    // nothing, because no file the toolkit writes begins with one.
    if (form.split('/').some((part) => part.startsWith('-'))) {
      throw new SeedkitError('path_escapes', `"${text}" has a segment beginning with a dash.`);
    }
  }
  return text;
}

// ──────────────────────────────────────────────────────── outreach safety ──

/**
 * The rules on sending, as code.
 *
 * Upstream enforces every one of these inside `closer.py`, and this product
 * calls `closer.py`, so re-stating them here is belt and braces — which is the
 * correct number of belts for the one feature in the toolkit that can put a
 * message in a stranger's inbox. The upstream check is in the tool the product
 * runs; this check is in the product, which is what gets audited.
 *
 * `SENDING_IS_NOT_HERE` is the one rule that is this product's and not
 * upstream's. Upstream sends through the founder's own Gmail connector, which
 * is right: outreach has to come from the founder's own address or it reads as
 * bulk and burns the domain. RaiseRoom's emailer is a transactional sender for
 * account mail, and the privacy policy says the email provider never holds a
 * counterparty's name. Sending investor outreach through it would break that
 * sentence, so this surface drafts, records the approval and hands over the
 * files — and says so on the page rather than offering a Send button that
 * should not exist.
 */
export const OUTREACH_RULES = Object.freeze({
  dailyCap: 20,
  maxCap: 50,
  maxTouches: 3,
  followUpDays: Object.freeze([3, 7]),
  optOutLine: "Not a fit? Reply 'no' and I won't follow up.",
  /** States from which nothing more is ever sent. A no is permanent. */
  terminal: Object.freeze(['passed', 'bounced', 'optout']),
  SENDING_IS_NOT_HERE: true,
});

/**
 * Whether what somebody typed counts as approving this batch.
 *
 * `closer.py` has the real parser and will refuse a reply it does not read as a
 * yes; this is the check the page makes before it bothers running anything, so
 * that a person who typed "maybe later" gets a sentence instead of a process.
 * Both have to agree for an email to exist, and neither is sufficient alone.
 */
export function assertApprovalReply(reply, { count = 1 } = {}) {
  const text = String(reply ?? '').trim();
  if (!text) {
    throw new SeedkitError('no_approval',
      'Type your answer to the batch above. Nothing is approved by leaving this blank.');
  }
  if (text.length > 400) {
    throw new SeedkitError('approval_too_long', 'An answer to a batch is a sentence, not a document.');
  }
  if (/[\r\n]/.test(text)) {
    throw new SeedkitError('approval_not_one_line', 'Answer in one line.');
  }
  // Refused, not interpreted. A reply holding both a yes and a no is a person
  // who has not decided, and guessing which half they meant is the one mistake
  // this whole path is built to avoid.
  const says = text.toLowerCase();
  const no = /\b(no|not|don'?t|do not|stop|wait|hold|cancel|later|nope)\b/.test(says);
  const yes = /\b(yes|yep|yeah|send|approved?|go|ok|okay|sure|fine|do it|ship)\b/.test(says);
  if (no && !yes) {
    throw new SeedkitError('approval_declined',
      'That does not read as a yes, so nothing was approved. Nothing has been sent.');
  }
  if (no && yes) {
    throw new SeedkitError('approval_ambiguous',
      'That reads as both a yes and a no, so nothing was approved. Say it again in one clear line.');
  }
  if (!yes) {
    throw new SeedkitError('approval_unclear',
      'That does not read as a yes, so nothing was approved. "Yes, send them" is enough.');
  }
  if (count > OUTREACH_RULES.dailyCap) {
    throw new SeedkitError('cap_exceeded',
      `A batch is at most ${OUTREACH_RULES.dailyCap} new emails a day. This one has ${count}.`);
  }
  return text;
}

/** Whether a draft carries the opt-out line every cold email must carry. */
export const carriesOptOut = (text) =>
  String(text ?? '').includes(OUTREACH_RULES.optOutLine);

// ───────────────────────────────────────────────────────────── the eleven ──

const arg = (name, label, kind, extra = {}) => Object.freeze({
  name, label, kind, required: false, hint: null, ...extra,
});

/**
 * The eleven.
 *
 * `commands` is the part a web form drives, and it is deliberately not every
 * flag upstream accepts. A page exposing ninety switches is a page nobody
 * finishes; what is here is the path through each tool that the README's own
 * worked example takes, which is the path a first raise actually walks. The
 * rest stay reachable — the same skills are in `.claude/skills/`, where every
 * argument upstream documents still works, and `argument-hint` in each
 * `SKILL.md` lists them. `extraFlags` names the ones a page cannot set and
 * where to find them, so a reader is told rather than left to wonder.
 */
export const SEED_SKILLS = Object.freeze([
  {
    key: 'scout', n: '01', skill: 'seed-scout', tool: 'scout.py',
    title: 'Competitor Scout', stage: 'RESEARCH',
    says: "Finds each rival's weak point in its own App Store reviews, and counts how many people said it.",
    network: "the App Store's public search and review feeds",
    reads: [], writes: ['competitors.json', 'reviews/'],
    commands: [
      {
        name: 'find', does: 'Find the competing apps', summary: 'Search the App Store for the apps people already use for this.',
        args: [
          arg('term', 'What they would search for', 'text', { positional: true, required: true, hint: 'A few words, as a buyer would type them.' }),
          arg('limit', 'How many', 'count', { flag: '--limit', min: 1, max: 50 }),
        ],
      },
      {
        name: 'themes', does: 'Read one app’s complaints', summary: 'What the low reviews of one app complain about.',
        args: [
          arg('app', 'App Store id, or its name', 'text', { positional: true, required: true }),
          arg('stars', 'Count a review as low at or under', 'count', { flag: '--stars', min: 1, max: 4 }),
          arg('pages', 'Pages of fifty reviews', 'count', { flag: '--pages', min: 1, max: 10 }),
        ],
      },
      {
        name: 'compare', does: 'Compare every rival’s weak point', summary: "Every rival's weak point, side by side. Writes competitors.json.",
        args: [
          arg('apps', 'App Store ids or names', 'text', { positional: true, required: true, repeat: true, hint: 'One per line. Two to five is the useful range.' }),
          arg('stars', 'Count a review as low at or under', 'count', { flag: '--stars', min: 1, max: 4 }),
          arg('pages', 'Pages of fifty reviews', 'count', { flag: '--pages', min: 1, max: 10 }),
          arg('write', 'Save it to the workspace', 'flag', { flag: '--write' }),
        ],
      },
      { name: 'show', does: 'Show what was found', summary: 'Print what is already in competitors.json.', args: [] },
    ],
    extraFlags: '`reviews` and `pricing`, and `--offline`, `--country` and `--rules`',
  },
  {
    key: 'market', n: '02', skill: 'seed-market', tool: 'market.py',
    title: 'Market Sizer', stage: 'RESEARCH',
    says: 'TAM top-down, SAM bottom-up and SOM, refusing any input whose source is vague and any result where SOM exceeds SAM.',
    network: null,
    reads: [], writes: ['market.json'],
    commands: [
      {
        name: 'top-down', does: 'Size it top-down', summary: 'Population × the share of them this is for × what they spend a year.',
        args: [
          arg('population', 'The population', 'number', { flag: '--population', required: true }),
          arg('population-source', 'Where that came from', 'url', { flag: '--population-source', required: true, hint: 'A link, or the name of the publication. "industry reports" is refused.' }),
          arg('population-name', 'What to call it', 'text', { flag: '--population-name' }),
          arg('share', 'The share of them', 'number', { flag: '--share', required: true, hint: '10% or 0.1.' }),
          arg('share-source', 'Where that came from', 'url', { flag: '--share-source', required: true }),
          arg('spend', 'What each spends a year', 'number', { flag: '--spend', required: true }),
          arg('spend-source', 'Where that came from', 'url', { flag: '--spend-source', required: true }),
          arg('level', 'Call the result', 'choice', { flag: '--level', options: ['tam', 'sam'] }),
          arg('write', 'Save it to the workspace', 'flag', { flag: '--write' }),
        ],
      },
      {
        name: 'bottom-up', does: 'Size it bottom-up', summary: 'Customers you can reach × purchases a year × price.',
        args: [
          arg('customers', 'Customers you can reach', 'number', { flag: '--customers', required: true }),
          arg('customers-source', 'Where that came from', 'url', { flag: '--customers-source', required: true }),
          arg('frequency', 'Purchases a year, each', 'number', { flag: '--frequency', required: true }),
          arg('frequency-source', 'Where that came from', 'url', { flag: '--frequency-source', required: true }),
          arg('price', 'The price of one', 'number', { flag: '--price', required: true }),
          arg('price-source', 'Where that came from', 'url', { flag: '--price-source', required: true }),
          arg('unit', 'What one purchase is', 'text', { flag: '--unit', hint: 'A walk, a seat, a box.' }),
          arg('level', 'Call the result', 'choice', { flag: '--level', options: ['sam', 'tam'] }),
          arg('write', 'Save it to the workspace', 'flag', { flag: '--write' }),
        ],
      },
      { name: 'show', does: 'Show the three figures', summary: 'The three figures as they stand.', args: [] },
      { name: 'check', does: 'Check the three figures hold up', summary: 'Whether SOM ≤ SAM ≤ TAM, and whether every input has a source.', args: [] },
    ],
    extraFlags: '`som` and `cite`',
  },
  {
    key: 'model', n: '03', skill: 'seed-model', tool: 'model.py',
    title: 'Financial Modeler', stage: 'NUMBERS',
    says: 'Thirty-six months of revenue, burn and cash, then runway, the breakeven month, peak burn and the unit economics.',
    network: null,
    // `assumptions.json` is in BOTH: the modeller reads it, and its own `init`
    // writes it. Leaving it out of `writes` meant the page told a founder it
    // was waiting for a file and named nothing that could produce one. The
    // Investor Updates metrics file was already declared this way; this is the
    // same thing said consistently.
    reads: ['assumptions.json'], writes: ['assumptions.json', 'model.json', 'model.csv'],
    commands: [
      { name: 'init', does: 'Start with the example numbers', summary: "Copy the example assumptions in, to edit.", args: [arg('force', 'Replace the ones already here', 'flag', { flag: '--force' })] },
      {
        name: 'run', does: 'Calculate the thirty-six months', summary: 'Run the thirty-six months.',
        args: [
          arg('write', 'Save model.json', 'flag', { flag: '--write' }),
          arg('months', 'Print every month, not just the summary', 'flag', { flag: '--months' }),
        ],
      },
      { name: 'funds', does: 'Check the use of funds adds up', summary: 'Whether the use of funds adds up to the raise.', args: [] },
      { name: 'csv', does: 'Download as a spreadsheet', summary: 'Export the months as a spreadsheet.', args: [] },
    ],
    extraFlags: '`--assumptions` and `--out`',
  },
  {
    key: 'plan', n: '04', skill: 'seed-plan', tool: 'plan.py',
    title: 'Business Planner', stage: 'STORY',
    says: 'The nine sections, with the market, the competitors and the model stitched in, and a flag on every figure two files disagree about.',
    network: null,
    reads: ['market.json', 'competitors.json', 'model.json'], writes: ['config.json', 'plan.json', 'plan.md'],
    commands: [
      {
        name: 'init', does: 'Set the company up', summary: 'Set up the company this workspace is about. Run this first.',
        args: [
          arg('name', 'Company name', 'text', { flag: '--name', required: true }),
          arg('one-liner', 'What it does, in one line', 'text', { flag: '--one-liner', required: true }),
          arg('tagline', 'The short line for the title slide', 'text', { flag: '--tagline' }),
          arg('sector', 'Sector', 'text', { flag: '--sector' }),
          arg('geography', 'Where', 'text', { flag: '--geography' }),
          arg('raise', 'Raising', 'number', { flag: '--raise', hint: '1500000, $1.5M or 750k.' }),
          arg('instrument', 'On what', 'text', { flag: '--instrument', hint: 'A post-money SAFE, priced equity.' }),
          arg('founder', "The founder's name", 'text', { flag: '--founder' }),
          arg('email', "The founder's own work address", 'text', { flag: '--email', hint: 'Outreach is drafted as coming from here. It is never sent from here by this product.' }),
          arg('address', "The company's mailing address", 'text', { flag: '--address', hint: 'Cold outreach carries it. Leave it out and the drafts say so.' }),
          arg('brand', 'Brand colour', 'colour', { flag: '--brand' }),
          arg('force', 'Replace what is already here', 'flag', { flag: '--force' }),
        ],
      },
      { name: 'build', does: 'Write the plan', summary: 'Write the plan, with the numbers pulled in.', args: [] },
      { name: 'check', does: 'Check the plan for gaps', summary: 'Empty sections, and figures that disagree between files.', args: [] },
    ],
    extraFlags: '`--ink`, `--accent`, `--stage` and `--today`',
  },
  {
    key: 'deck', n: '05', skill: 'seed-deck', tool: 'deck.py',
    title: 'Pitch Deck Designer', stage: 'STORY',
    says: 'Ten slides as one self-contained file, then linted: 35 words a slide, one idea a slide, and every number traced to a file.',
    network: null,
    reads: ['plan.json'], writes: ['deck.html'],
    commands: [
      {
        name: 'build', does: 'Build the deck', summary: 'Write the deck.',
        args: [
          arg('brand', 'Brand colour', 'colour', { flag: '--brand' }),
          arg('ink', 'Text colour', 'colour', { flag: '--ink' }),
          arg('accent', 'Accent colour', 'colour', { flag: '--accent' }),
        ],
      },
      { name: 'outline', does: 'Read the slides as text', summary: 'What each slide says, as text.', args: [] },
      { name: 'lint', does: 'Check the deck against the rules', summary: 'Check it against the rules.', args: [] },
    ],
    extraFlags: '`--plan` and `--out`',
  },
  {
    key: 'investors', n: '06', skill: 'seed-investors', tool: 'investors.py',
    title: 'Investor Finder', stage: 'OUTREACH',
    says: 'Ranks investors 0 to 100 on stage, sector, check size, geography and how recent their last relevant deal is, with a link on every row.',
    network: 'SEC EDGAR full-text search and Form D filings',
    reads: ['config.json'], writes: ['investors.json', 'formd.json'],
    commands: [
      {
        name: 'formd', does: 'Find who funded companies like this', summary: 'Who in this space raised, how much and when, from SEC Form D filings.',
        args: [
          arg('q', 'The space, in a few words', 'text', { flag: '--q', required: true, hint: 'Pet care, vertical SaaS, fintech lending.' }),
          arg('since', 'Filed since', 'date', { flag: '--since', required: true }),
          arg('until', 'Filed until', 'date', { flag: '--until' }),
          arg('max', 'Filings to read', 'count', { flag: '--max', min: 1, max: 500 }),
          arg('write', 'Save formd.json', 'flag', { flag: '--write' }),
        ],
      },
      {
        name: 'add', does: 'Add one investor by hand', summary: 'Add one investor, with the sources you read.',
        args: [
          arg('name', 'Their name', 'text', { flag: '--name', required: true }),
          arg('firm', 'The firm', 'text', { flag: '--firm' }),
          arg('role', 'Their role', 'text', { flag: '--role' }),
          arg('email', 'Their address', 'text', { flag: '--email' }),
          arg('stage', 'Stages they do', 'text', { flag: '--stage', hint: 'pre-seed; seed' }),
          arg('check', 'Their check size', 'text', { flag: '--check', hint: '250K-1M' }),
          arg('sectors', 'Sectors', 'text', { flag: '--sectors', hint: 'pet care; marketplaces' }),
          arg('geo', 'Where they invest', 'text', { flag: '--geo' }),
          arg('last-deal', 'Their last relevant deal', 'text', { flag: '--last-deal' }),
          arg('last-deal-date', 'When', 'date', { flag: '--last-deal-date' }),
          arg('source', 'A public link for the above', 'url', { flag: '--source', repeat: true, hint: 'One per line. A row with no source ranks last and says why.' }),
          arg('warm-intro', 'You have a warm intro', 'flag', { flag: '--warm-intro' }),
          // Without this The Closer refuses every draft for this investor, and
          // is right to: it will not send a line that could have gone to
          // anybody. The field was missing from this form, which made skill 07
          // unusable from these pages while looking like it worked — it
          // reported "Drafted 0 intros" and the reason was never on screen.
          arg('personal-line', 'One real sentence about this investor', 'text', { flag: '--personal-line', hint: 'From something they actually did — a deal, a post, a talk. A line that could go to any investor is refused, and so is a draft without one.' }),
          arg('notes', 'Anything else worth keeping', 'text', { flag: '--notes' }),
        ],
      },
      {
        name: 'import', does: 'Import a list from a file', summary: 'Add investors from a CSV or JSON file already in the workspace.',
        args: [arg('file', 'The file', 'file', { positional: true, required: true, hint: 'A path inside this workspace.' })],
      },
      { name: 'rank', does: 'Rank the list by fit', summary: 'Rank the list, and say why each row sits where it does.', args: [] },
      { name: 'show', does: 'Show the list', summary: 'The list as it stands.', args: [] },
    ],
    extraFlags: '`--no-details`, `--no-amendments`, `--ua` and `--offline`',
  },
  {
    key: 'closer', n: '07', skill: 'seed-closer', tool: 'closer.py',
    title: 'The Closer', stage: 'OUTREACH',
    says: 'Drafts one email per investor, holds the batch until somebody says yes in their own words, then tracks every reply to a booked call or a closed thread.',
    network: null,
    reads: ['config.json', 'investors.json'], writes: ['pipeline.json', 'outreach/', 'calls/'],
    sends: true,
    commands: [
      {
        name: 'draft', does: 'Draft one email per investor', summary: 'One email per investor. Writes files; sends nothing.',
        args: [
          arg('top', 'The best-fitting N', 'count', { flag: '--top', min: 1, max: 50 }),
          arg('min-fit', 'Only those scoring at least', 'count', { flag: '--min-fit', min: 0, max: 100 }),
          arg('dry-run', 'Show what would be drafted, write nothing', 'flag', { flag: '--dry-run' }),
        ],
      },
      { name: 'batch', does: 'See the batch waiting for a yes', summary: 'The batch waiting for a yes, and its id.', args: [] },
      { name: 'outbox', does: 'See what is approved and ready to send', summary: 'What has been approved and is waiting to be sent, from the founder’s own mail.', args: [] },
      { name: 'due', does: 'See who is due a follow-up', summary: 'Who is due a follow-up today.', args: [] },
      {
        name: 'followup', does: 'Draft the next follow-up', summary: 'Draft the next touch. Three at most, and never after a reply.',
        args: [
          arg('due', 'Everyone due today', 'flag', { flag: '--due' }),
          arg('extra', 'One extra line', 'text', { flag: '--extra', hint: 'A demo link, a new number.' }),
        ],
      },
      {
        name: 'reply', does: 'Record an investor’s reply', summary: 'Sort a reply: interested, a question, not now, a no, an opt-out, a bounce.',
        args: [
          arg('id', 'Which investor', 'text', { flag: '--id', required: true }),
          arg('text', 'What they wrote, word for word', 'text', { flag: '--text', required: true }),
        ],
      },
      { name: 'status', does: 'See the funnel', summary: 'The funnel: drafted, approved, sent, replied, booked, closed.', args: [] },
    ],
    extraFlags: '`log`, `book` and `approve` — `approve` is reached from the batch page, not here, so that a yes is always recorded against the batch it was shown for',
  },
  {
    key: 'coach', n: '08', skill: 'seed-coach', tool: 'coach.py',
    title: 'Pitch Coach', stage: 'OUTREACH',
    says: "The questions this investor will ask about these numbers, and a grade on the answer against what investors listen for.",
    network: null,
    reads: ['competitors.json', 'model.json', 'market.json', 'investors.json', 'pipeline.json'], writes: ['coach/'],
    commands: [
      {
        name: 'drill', does: 'Drill the hard questions', summary: 'The hard questions, with your own figures next to each.',
        args: [
          arg('n', 'How many', 'count', { flag: '--n', min: 1, max: 40 }),
          arg('investor', 'Tailored to', 'text', { flag: '--investor', hint: 'An id or a name from the investor list.' }),
          arg('customers', 'What you call your customers', 'text', { flag: '--customers', hint: 'Owners, teams, buyers.' }),
          arg('write', 'Save it', 'flag', { flag: '--write' }),
        ],
      },
      {
        name: 'grade', does: 'Grade one of my answers', summary: 'Grade a written answer.',
        args: [
          arg('answer', 'The answer', 'text', { flag: '--answer', required: true }),
          arg('question', 'To which question', 'text', { flag: '--question', hint: 'A question id from the drill.' }),
        ],
      },
      {
        name: 'agenda', does: 'Plan a booked call', summary: 'A plan for a booked first call.',
        args: [
          arg('investor', 'Which investor', 'text', { flag: '--investor', required: true }),
          arg('minutes', 'How long', 'count', { flag: '--minutes', min: 5, max: 120 }),
          arg('write', 'Save it', 'flag', { flag: '--write' }),
        ],
      },
    ],
    extraFlags: '`--category`, `--seed`, `--provider` and `--file`',
  },
  {
    key: 'terms', n: '09', skill: 'seed-terms', tool: 'terms.py',
    title: 'Term Sheet Reader', stage: 'DILIGENCE',
    says: 'What a SAFE owns and what it converts into, a priced round with the option-pool shuffle, and the clauses to ask a lawyer about. Not legal advice.',
    network: null,
    reads: [], writes: ['terms/'],
    commands: [
      {
        name: 'safe', does: 'Work out a SAFE', summary: 'What a post-money SAFE owns, and what it becomes at a priced round.',
        args: [
          arg('investment', 'The investment', 'number', { flag: '--investment', required: true }),
          arg('cap', 'Post-money valuation cap', 'number', { flag: '--cap' }),
          arg('discount', 'Discount', 'number', { flag: '--discount', hint: '20 for 20%.' }),
          arg('round-pre', 'The later round’s pre-money', 'number', { flag: '--round-pre' }),
          arg('round-raise', 'The later round’s new money', 'number', { flag: '--round-raise' }),
          arg('pool', 'Unissued pool after the round', 'number', { flag: '--pool', hint: '10 for 10%.' }),
          arg('write', 'Save it to the workspace', 'flag', { flag: '--write' }),
        ],
      },
      {
        name: 'round', does: 'Work out a priced round', summary: "A priced round's cap table, and everyone's dilution.",
        args: [
          arg('pre', 'Pre-money valuation', 'number', { flag: '--pre', required: true }),
          arg('raise', 'New money', 'number', { flag: '--raise', required: true }),
          arg('pool', 'Unissued pool after the round', 'number', { flag: '--pool' }),
          arg('shares', 'Fully diluted shares before the round', 'number', { flag: '--shares' }),
          arg('write', 'Save it to the workspace', 'flag', { flag: '--write' }),
        ],
      },
      {
        name: 'scan', does: 'Scan a term sheet for traps', summary: 'Flag the clauses to ask a lawyer about, with a severity on each.',
        args: [
          arg('file', 'The term sheet', 'file', { positional: true, required: true, hint: 'A text file in this workspace. Upload it first.' }),
          arg('write', 'Save the result', 'flag', { flag: '--write' }),
        ],
      },
    ],
    extraFlags: '`--other`, `--safe`, `--cap-table` and `--pool-now`',
  },
  {
    key: 'dataroom', n: '10', skill: 'seed-dataroom', tool: 'dataroom.py',
    title: 'Data Room Builder', stage: 'DILIGENCE',
    says: 'The nine folders, checked against a 25-item list — present, missing or too old to send — and what to share before a term sheet rather than after.',
    network: null,
    reads: [], writes: ['dataroom/'],
    commands: [
      { name: 'init', does: 'Create the nine folders', summary: 'Create the nine folders.', args: [] },
      {
        name: 'check', does: 'Check what is missing or stale', summary: 'Present, missing, or stale.',
        args: [arg('stage', 'For which stage', 'choice', { flag: '--stage', options: ['before', 'after', 'all'] })],
      },
      { name: 'index', does: 'Write an index of every file', summary: 'Write an index describing every file.', args: [] },
      {
        name: 'share-list', does: 'See what to share, and when', summary: 'What to share before a term sheet, and what only after.',
        args: [arg('stage', 'For which stage', 'choice', { flag: '--stage', options: ['before', 'after', 'all'] })],
      },
    ],
    extraFlags: '`--today`',
  },
  {
    key: 'updates', n: '11', skill: 'seed-updates', tool: 'update.py',
    title: 'Investor Updates', stage: 'AFTER',
    says: 'The monthly update: every metric with its growth, the highlights, the lowlights, the asks, and runway worked out from cash and average net burn.',
    network: null,
    reads: ['config.json', 'metrics.json'], writes: ['metrics.json', 'updates/'],
    commands: [
      { name: 'init', does: 'Start a metrics file', summary: 'Start a metrics file, to edit.', args: [arg('force', 'Replace the one already here', 'flag', { flag: '--force' })] },
      {
        name: 'add', does: 'Record this month’s numbers', summary: "Record a month's numbers and notes.",
        args: [
          arg('month', 'Which month', 'month', { flag: '--month', required: true, hint: '2026-11.' }),
          arg('set', 'A metric', 'text', { flag: '--set', repeat: true, hint: 'One per line, as name=value. revenue=48200' }),
          arg('cash', 'Cash at month end', 'number', { flag: '--cash' }),
          arg('money-in', 'New funding that arrived', 'number', { flag: '--money-in' }),
          arg('highlight', 'A highlight', 'text', { flag: '--highlight', repeat: true, hint: 'One per line.' }),
          arg('lowlight', 'A lowlight', 'text', { flag: '--lowlight', repeat: true, hint: 'One per line. An update with none reads as a brochure.' }),
          arg('ask', 'An ask', 'text', { flag: '--ask', repeat: true, hint: 'One per line.' }),
          arg('tldr', 'Your own TL;DR line', 'text', { flag: '--tldr' }),
        ],
      },
      {
        name: 'write', does: 'Write the month’s update', summary: 'Write the month’s update. Sends nothing.',
        args: [
          arg('month', 'Which month', 'month', { flag: '--month', hint: 'The latest in the file, if left blank.' }),
          arg('to', 'Which version', 'choice', { flag: '--to', options: ['investors', 'prospects'], hint: 'The prospects version carries no cash and no runway.' }),
        ],
      },
    ],
    extraFlags: '`--net-burn` and `--stdout`',
  },
]);

const SKILL_BY_KEY = new Map(SEED_SKILLS.map((s) => [s.key, s]));

export const SEED_SKILL_KEYS = Object.freeze(SEED_SKILLS.map((s) => s.key));

/** A skill, by its key. Refuses rather than returning undefined. */
export function skillByKey(key) {
  const found = SKILL_BY_KEY.get(String(key ?? ''));
  if (!found) throw new SeedkitError('no_such_skill', `There is no Seed skill called "${key}".`, 404);
  return found;
}

/** One of a skill's declared commands. Refuses rather than returning undefined. */
export function commandOf(skill, name) {
  const found = skill.commands.find((c) => c.name === String(name ?? ''));
  if (!found) {
    throw new SeedkitError('no_such_command',
      `${skill.title} has no "${name}". It has: ${skill.commands.map((c) => c.name).join(', ')}.`, 404);
  }
  return found;
}

/** The skills of one stage, in order. */
export const skillsOfStage = (stageKey) => SEED_SKILLS.filter((s) => s.stage === stageKey);

// ───────────────────────────────────────────────────────────── the argv ──

/**
 * The argv for one command of one skill, from what somebody typed.
 *
 * The only way an argv is made. Note what is NOT a parameter: the workspace.
 * `--dir` is added by the runner from the path it resolved for the organisation
 * the caller authorised, so there is no code path by which a value a user
 * supplied can become the directory a tool reads. See the note at the top.
 *
 * `--json` is added wherever the command accepts it, because the page shows the
 * result as a page and parses it rather than printing a terminal transcript.
 * Which commands accept it is upstream's business, so it is passed and the
 * runner falls back to the plain output if a tool refuses it — rather than this
 * file keeping a list that upstream can change.
 *
 * @param {object} skill    from SEED_SKILLS
 * @param {string} command  one of its commands
 * @param {object} values   name → what a form sent. Unknown names are refused.
 * @returns {string[]}      argv after the script path, without `--dir`
 */
export function buildArgv(skill, command, values = {}) {
  const cmd = commandOf(skill, command);
  const given = { ...values };

  // Refused, not ignored. An argument the catalogue does not declare is either
  // a typo, in which case silently dropping it means a tool quietly run with
  // different arguments than the page showed, or it is somebody trying `--dir`.
  const declared = new Set(cmd.args.map((a) => a.name));
  for (const name of Object.keys(given)) {
    if (!declared.has(name)) {
      throw new SeedkitError('unknown_argument',
        `"${name}" is not an argument of ${skill.title} ${cmd.name}.`);
    }
  }

  const positional = [];
  const flags = [];

  for (const a of cmd.args) {
    const kind = KINDS[a.kind];
    if (!kind) throw new SeedkitError('bad_catalogue', `"${a.kind}" is not an argument kind.`, 500);

    const raw = given[a.name];
    const absent = raw === undefined || raw === null || String(raw).trim() === '';

    if (a.kind === 'flag') {
      // A checkbox arrives as a string, or not at all. Anything falsy-looking
      // is treated as unchecked rather than as a value, because a form cannot
      // express "this flag, set to false".
      const on = !absent && !['0', 'false', 'off', 'no'].includes(String(raw).toLowerCase());
      if (on) flags.push(a.flag);
      continue;
    }

    if (absent) {
      if (a.required) {
        throw new SeedkitError('argument_required', `${a.label} is needed to run this.`);
      }
      continue;
    }

    // A repeatable argument is one textarea, one value a line. Blank lines are
    // dropped: a trailing newline is how every textarea in every browser ends.
    const parts = a.repeat
      ? String(raw).split('\n').map((p) => p.trim()).filter(Boolean)
      : [raw];

    if (a.repeat && !parts.length) {
      if (a.required) throw new SeedkitError('argument_required', `${a.label} is needed to run this.`);
      continue;
    }
    if (a.repeat && parts.length > 50) {
      throw new SeedkitError('too_many_values', `${a.label} takes at most 50 lines.`);
    }

    for (const part of parts) {
      const checked = kind.check(part, a);
      if (a.positional) positional.push(checked);
      else flags.push(a.flag, checked);
    }
  }

  // Positionals after the subcommand and before the flags. argparse accepts
  // either order, and this one is what a person reading the audit log expects.
  return [cmd.name, ...positional, ...flags];
}

// ───────────────────────────────────────────────── where the workflow is ──

/**
 * What can be run now, and what is waiting on something.
 *
 * `present` is the set of workspace paths that exist. A skill is `ready` when
 * everything it reads is there, and `done` when everything it writes is. A
 * skill with nothing to read is always ready — which is correct for the scout
 * and the market sizer, the two places a raise actually starts.
 *
 * `blockedBy` names the missing files rather than the skills that write them,
 * because a founder who copied a `competitors.json` in by hand has satisfied
 * the dependency and should not be told to run the scout.
 */
export function workflowStatus(present = []) {
  const have = present instanceof Set ? present : new Set(present);
  // A directory counts as present when anything is inside it.
  const has = (path) => have.has(path)
    || (path.endsWith('/') && [...have].some((p) => p.startsWith(path)));

  return SEED_SKILLS.map((skill) => {
    const blockedBy = skill.reads.filter((f) => !has(f));

    // A file a skill both reads and writes is scaffolding, not output: the
    // modeller's `init` creates the assumptions you then edit, and the update
    // skill's creates the metrics file. Counting those as output would call
    // the modeller "done" because an empty example file exists, which is the
    // opposite of what the word is for. They stay in `writes` because the page
    // needs to know which step produces them.
    const outputs = skill.writes.filter((f) => !skill.reads.includes(f));

    return {
      key: skill.key,
      stage: skill.stage,
      ready: blockedBy.length === 0,
      blockedBy,
      done: outputs.length > 0 && outputs.every((f) => has(f)),
      wrote: skill.writes.filter((f) => has(f)),
    };
  });
}

/**
 * The next thing worth doing.
 *
 * The first skill in order that is ready and not done. Null when there is
 * nothing — either a fresh workspace with no config, which the page handles
 * separately, or a raise that has been all the way through.
 */
export function nextStep(present = []) {
  const status = workflowStatus(present);
  return status.find((s) => s.ready && !s.done)?.key ?? null;
}
