/**
 * A deterministic runner, including its misbehaviours.
 *
 * The same role `src/advisor/fake.js` and `src/extract/fake.js` play: it makes
 * the service layer and the pages testable without the thing on the other side
 * of the seam. There is no Python here and no process started, so the suite
 * runs on a machine with no interpreter and in CI with nothing installed, which
 * is the point — `test/seedkit.test.js` is about what this product does with a
 * result, and that is the part a test can hold to an answer.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * IT IS NOT A SIMULATION OF THE ELEVEN TOOLS
 *
 * Deliberately. A fake that reproduced upstream's arithmetic would be upstream's
 * arithmetic maintained twice, and the second copy would drift and then be
 * trusted. What it reproduces is the *shape* of a run: an exit status, two
 * streams, a file or two appearing in the workspace, and the handful of ways a
 * real tool refuses.
 *
 * `scripted` is how a test asks for a particular one of those. Without it every
 * run succeeds, which is what most tests want, and `calls` records every argv
 * so that a test can assert the product passed what it displayed — which is the
 * assertion that actually matters, because `buildArgv` is the only thing
 * standing between a form field and a command line.
 */

import { assertResult } from './interface.js';

/**
 * @param {object} [options]
 * @param {object} [options.scripted]
 *   Keyed `"<skill> <command>"`, or `"<skill>"` for any command of it. Each
 *   value is `{ code?, stdout?, stderr?, json?, writes?, throws? }`. `writes`
 *   is `{ path: contents }` and is applied to the workspace the run was given,
 *   so a test can drive the workflow forward the way a real tool does.
 * @param {object} [options.workspaces]
 *   The workspace factory, when `writes` is used. Without it `writes` is
 *   ignored rather than silently failing — a fake that pretended to write
 *   would make `workflowStatus` tests pass against nothing.
 */
export function fakeSeedkitRunner({ scripted = {}, workspaces = null } = {}) {
  const calls = [];

  return {
    id: 'fake-seedkit',
    version: 'test',
    interpreter: 'none',
    pythonVersion: null,
    calls,

    /** What a test asserts against. The last run, for the common case. */
    get lastCall() { return calls[calls.length - 1] ?? null; },

    run({ skill, tool, argv = [], dir, env = {}, orgId = null }) {
      const command = argv[0] ?? '';
      calls.push({ skill, tool, command, argv: [...argv], dir, env: { ...env }, orgId });

      const plan = scripted[`${skill} ${command}`] ?? scripted[skill] ?? null;

      if (plan?.throws) throw plan.throws;

      // Applied before the result is returned, in that order, because that is
      // the order the real thing has: a tool writes its file and then exits.
      // A test asserting on a workspace after a refused run should see what a
      // refused run leaves behind, which is whatever it wrote before it stopped.
      if (plan?.writes && workspaces && orgId) {
        const ws = workspaces.for(orgId);
        ws.ensure();
        for (const [path, contents] of Object.entries(plan.writes)) {
          ws.write(path, typeof contents === 'string' ? contents : JSON.stringify(contents, null, 2));
        }
      }

      const code = plan?.code ?? 0;
      const stdout = plan?.stdout
        ?? (plan?.json ? JSON.stringify(plan.json, null, 2) : `${skill} ${command}: nothing to report.`);

      return assertResult({
        code,
        stdout,
        stderr: plan?.stderr ?? '',
        json: plan?.json ?? null,
        ms: 1,
      });
    },
  };
}

/**
 * The refusals a real tool actually produces, by name.
 *
 * Taken from the eleven tools' own error paths, so that a test about how the
 * product presents a refusal is a test about a refusal that happens. Each exits
 * non-zero with the explanation on stderr, which is the contract in
 * `interface.js` and the reason the page can print a tool's own wording instead
 * of inventing one.
 */
export const REFUSALS = Object.freeze({
  /** seed-market: the one invariant it will not let you break. */
  som_exceeds_sam: {
    code: 2,
    stderr: 'SOM (12,000,000) is larger than SAM (8,400,000). One of the three is wrong.',
  },
  /** seed-market: a source it will not accept. */
  vague_source: {
    code: 2,
    stderr: 'A source of "industry reports" is not a source. Give the URL or name the publication.',
  },
  /** seed-model: a missing input is an error, never a guess. */
  missing_assumption: {
    code: 2,
    stderr: 'assumptions.json has no "take_rate". Every figure traces to an input; none is invented.',
  },
  //
  // The two below stay at exit 1, because `closer.py` alone spends 1 on its
  // errors while the other ten use 2 — see `verdictOf`. Both carry stderr,
  // which is what classifies them.
  /** seed-closer: the check that makes an approval mean something. */
  batch_changed: {
    code: 1,
    stderr: 'batch b7f2 is not the batch waiting now (a194): it changed since it was shown. '
      + 'Run batch again and show it to the user',
  },
  /** seed-closer: nothing to approve. */
  nothing_waiting: {
    code: 1,
    stderr: "nothing is waiting for a yes (or today's cap is used): run batch",
  },
  /** seed-plan: the shared config has to exist before anything reads it. */
  no_config: {
    code: 2,
    stderr: 'seed/config.json is missing. Run plan init first.',
  },
  /** seed-investors: EDGAR requires a caller to identify itself. */
  no_user_agent: {
    code: 2,
    stderr: 'SEC EDGAR requires a User-Agent naming who is asking. Set SEC_USER_AGENT or '
      + 'sec_user_agent in config.json.',
  },
});

/**
 * A tool whose answer is no.
 *
 * Exit 1, nothing on stderr. `dataroom check` with an empty room, `closer
 * outbox` with nothing approved, `closer due` with nobody to chase. Not errors,
 * and the first version of this integration showed them as errors — which is
 * why they have a name here now.
 */
export const NEGATIVE = Object.freeze({
  empty_dataroom: {
    code: 1,
    stdout: [
      'Leashly data room, 2026-12-07: 0 of 25 items present.',
      '  01 Company',
      '    MISSING One-pager / executive summary [before]',
    ].join('\n'),
  },
  nothing_approved: { code: 1, stdout: 'Nothing is approved and waiting to be sent.' },
  nobody_due: { code: 1, stdout: 'Nobody is due a follow-up today.' },
});
