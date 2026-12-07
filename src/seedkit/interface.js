/**
 * The Seed runner contract.
 *
 * As with `src/advisor/interface.js` and `src/extract/interface.js`, this is the
 * seam where the tested part stops. Beyond it is a Python interpreter running a
 * script this repository vendors but does not own, and what that script prints
 * is checked but not predicted.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE CONTRACT
 *
 *   {
 *     id:      'python3-seedkit-v1',
 *     version: '2026-12-07',
 *
 *     async run({ skill, tool, argv, dir, env, timeoutMs }) -> {
 *       ok:       boolean,     // the tool answered, yes or no
 *       verdict:  'yes' | 'no' | 'refused',
 *       code:     number,      // its exit status
 *       stdout:   string,
 *       stderr:   string,
 *       json:     object|null, // stdout parsed, when stdout was JSON
 *       ms:       number,      // how long it took
 *     }
 *   }
 *
 * `skill` is a folder under `.claude/skills` and `tool` a file in it — both
 * from the catalogue in `src/domain/seedkit.js`, never from a request. `argv`
 * is what `buildArgv` produced. `dir` is the absolute path of one
 * organisation's workspace.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT AN IMPLEMENTATION MUST DO
 *
 * 1. Pass `argv` as an argument vector. Never build a command line and never
 *    go through a shell. One investor's name containing a quotation mark is
 *    enough for the difference to matter, and the failure is not a crash — it
 *    is a tool run with arguments nobody chose.
 *
 * 2. Pass `--dir` itself, from `dir`, after `argv`. The catalogue refuses
 *    `--dir` as a user-supplied argument precisely so that this is the only
 *    place it is ever set. An implementation that let `argv` name the directory
 *    would let one organisation read another's raise.
 *
 * 3. Give the process a clean environment. Not the server's: the server's holds
 *    `MODEL_API_KEY`, `EMAIL_SERVER_TOKEN`, `STORAGE_SECRET` and
 *    `SESSION_SECRET`, and none of the eleven tools has any use for any of
 *    them. `env` is what the caller decided the tool may see, which today is
 *    at most `SEC_USER_AGENT`.
 *
 * 4. Time out, and kill the process when it does. Two of the eleven read from
 *    the network, so a hung request is a normal Tuesday rather than a
 *    hypothetical.
 *
 * 5. Cap what it will read back. A tool asked for ten pages of reviews prints
 *    a lot, and a runner that buffers without limit turns one request into the
 *    whole process's memory.
 *
 * 6. Return rather than throw when a tool says no. A thrown error is for the
 *    runner failing, not for the tool disagreeing — see `verdictOf`, which is
 *    where the difference between the two is worked out.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT IT MUST NOT DO
 *
 *   · Run anything but a declared tool of a declared skill.
 *   · Interpret `argv`, reorder it, or add to it beyond `--dir`.
 *   · Retry. One of these eleven posts nothing and reads public data, but
 *     `closer.py approve` records a person's consent, and a runner that retries
 *     a call it is unsure about would record it twice.
 */

export const SEEDKIT_CONTRACT_VERSION = '1';

/**
 * Three outcomes, from a convention that is not quite uniform.
 *
 * This matters more than it looks, and getting it wrong was a real bug here:
 * `dataroom check` reporting "0 of 25 items present" exits 1, and the first
 * version of this integration put that on the page under a red banner reading
 * "the tool refused". It had not refused. It had done its job and the answer
 * was no, which for a data-room checklist is the whole point of running it.
 *
 * What the eleven actually do, read from their own source:
 *
 *   exit 0   Yes. It did the thing, or the answer is affirmative.
 *   exit 1   Either "the answer is no" — nothing is approved, 0 of 25 items are
 *            present, nobody is due a follow-up — printed on stdout; OR, in
 *            `closer.py` alone, an error, printed on stderr.
 *   exit 2   An error, printed on stderr. Nine of the eleven use this.
 *
 * So the exit code alone cannot classify, because `closer.py` spends 1 on both
 * meanings. The signal that holds across all eleven is the code together with
 * whether anything reached stderr: a negative answer is written to stdout and
 * leaves stderr empty, and an error is written to stderr.
 *
 * It errs towards `refused`, deliberately. A host whose Python writes a
 * deprecation warning to stderr would turn a "no" into a "refused" — and since
 * both show the tool's own words, the cost of that is a heading that reads more
 * alarming than it should, against the cost in the other direction of an error
 * presented as an ordinary answer.
 */
export const VERDICTS = Object.freeze(['yes', 'no', 'refused']);

export function verdictOf({ code, stderr = '' }) {
  if (code === 0) return 'yes';
  if (code === 1 && !String(stderr).trim()) return 'no';
  return 'refused';
}

/** What a tool is allowed to do before it is killed. */
export const DEFAULT_TIMEOUT_MS = 120_000;

/** The most stdout or stderr that is read back from one run. */
export const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export class SeedkitRunnerError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function assertRunner(runner) {
  if (!runner || typeof runner !== 'object') {
    throw new SeedkitRunnerError('no_runner', 'a runner is required');
  }
  for (const field of ['id', 'version']) {
    if (!runner[field]) {
      throw new SeedkitRunnerError('runner_unidentified',
        `a runner must carry ${field} — every run is recorded in the audit log with the runner that `
        + 'performed it, so that a figure in a model stays explicable after the host is rebuilt');
    }
  }
  if (typeof runner.run !== 'function') {
    throw new SeedkitRunnerError('runner_incomplete', 'a runner must implement run()');
  }
  return runner;
}

/**
 * The result shape, checked.
 *
 * Called on the way back from every implementation, including the real one.
 * A runner that returned a string where a number belongs would otherwise reach
 * a page and render as the word "undefined" — which `test/pages.test.js`
 * catches, but only for the pages a fixture happens to cover.
 */
export function assertResult(result) {
  if (!result || typeof result !== 'object') {
    throw new SeedkitRunnerError('runner_returned_nothing', 'a runner must return a result');
  }
  const { code, stdout, stderr } = result;
  if (!Number.isInteger(code)) {
    throw new SeedkitRunnerError('runner_result_malformed', 'a runner must return an integer exit code');
  }
  if (typeof stdout !== 'string' || typeof stderr !== 'string') {
    throw new SeedkitRunnerError('runner_result_malformed', 'a runner must return stdout and stderr as strings');
  }
  const verdict = verdictOf({ code, stderr });

  return {
    // `ok` is "the tool answered", which includes answering no. The three-way
    // `verdict` is what a page should branch on; `ok` is for the one question
    // callers actually ask, which is whether to show an error.
    ok: verdict !== 'refused',
    verdict,
    code,
    stdout,
    stderr,
    json: result.json ?? null,
    ms: Number.isFinite(result.ms) ? result.ms : 0,
    truncated: result.truncated === true,
  };
}
