/**
 * The runner that actually executes a Seed tool.
 *
 * Written against `interface.js` and imported by `server.mjs` and nowhere else,
 * for the same reason `src/advisor/anthropic.js` and `src/email/postmark.js`
 * are: a dependency on something outside this process should appear in exactly
 * one file, so that a reader can find every one of them by reading that file.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * WHY `spawnSync` AND NOT A PROMISE
 *
 * Every service function in this product is synchronous. `src/api/service.js`
 * returns `{ status, body }`, the database adapter is synchronous because
 * `node:sqlite` is, and a route handler returns a rendered page. Making one
 * surface asynchronous would mean an async path through `shell()` and
 * `attempt()` that no other page uses, for the sake of a call that the request
 * is waiting for anyway — the founder clicked Run and is looking at a spinner
 * either way.
 *
 * The cost is a worker occupied for the duration, which is why the timeout is
 * not optional and why the two tools that read from the network are the two
 * with the shortest useful page counts. A deployment expecting many
 * simultaneous raises should run more than one process; `docs/DEPLOY.md` says
 * so, and the application has always been horizontal.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * THE ENVIRONMENT, AND WHY IT IS ALMOST EMPTY
 *
 * The server's environment holds `MODEL_API_KEY`, `EMAIL_SERVER_TOKEN`,
 * `STORAGE_SECRET` and `SESSION_SECRET`. A child process inherits the parent's
 * environment unless told otherwise, and not one of the eleven tools has any
 * use for a credential of ours, so the child's environment is built rather than
 * inherited.
 *
 * IT IS BUILT BY REMOVING, NOT BY ALLOWING, AND THAT WAS A CORRECTION.
 *
 * The first version passed an allow-list: PATH, SystemRoot, windir, TEMP, LANG.
 * It is the stricter design and it did not work. On the machine this was first
 * run on, `python3` is the Windows install-manager shim, which needs
 * LOCALAPPDATA, APPDATA and USERPROFILE to find the interpreter it manages —
 * without them it printed its own help to stderr and exited 1, for all eleven
 * tools, which looks exactly like eleven broken tools.
 *
 * The lesson is not "add three more names". It is that the set of variables an
 * interpreter needs in order to start is a property of somebody else's host and
 * cannot be enumerated from here, while the set of variables THIS application
 * holds that must not leave it is a closed set that this repository owns: every
 * one of them is read in `boot.js` or `server.mjs` and listed in
 * `.env.example`. So that is the set that is named, in `WITHHELD` below, and
 * `SECRETISH` catches the shape of a credential somebody adds later without
 * reading this comment.
 *
 * The residual risk is honest and worth writing down: a future variable that is
 * secret, is not in `WITHHELD`, and is not named like a secret would be
 * inherited. `test/seedkit.test.js` asserts the current set, which is what
 * makes adding to `WITHHELD` a thing a reviewer sees.
 *
 * `PYTHONDONTWRITEBYTECODE` is set because the skills directory is part of the
 * repository and a `__pycache__` appearing in it is a diff nobody made.
 * `PYTHONPATH` is cleared: these scripts import only the standard library, and
 * an inherited `PYTHONPATH` is a way for something on the host to decide what
 * `import json` means. Both are belt and braces under `-I`, which already
 * ignores every `PYTHON*` variable — kept anyway, because the day somebody has
 * a reason to drop `-I` is the day they would matter.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, sep } from 'node:path';
import {
  assertResult, DEFAULT_TIMEOUT_MS, MAX_OUTPUT_BYTES, SeedkitRunnerError,
} from './interface.js';

const here = dirname(fileURLToPath(import.meta.url));

/** Where the vendored skills live. One place, so a move is one edit. */
export const SKILLS_DIR = resolve(join(here, '..', '..', '.claude', 'skills'));

/**
 * This application's own configuration, which no Seed tool is given.
 *
 * Every name here is read by `src/web/boot.js` or `server.mjs` and documented
 * in `.env.example`. That is what makes the list closed: there is no other
 * reader of configuration in this product, so a variable that matters to it is
 * a variable that appears in one of those two files.
 */
export const WITHHELD = Object.freeze([
  // Credentials.
  'MODEL_API_KEY', 'EMAIL_SERVER_TOKEN', 'BILLING_API_KEY', 'BILLING_WEBHOOK_SECRET',
  'STORAGE_SECRET', 'SESSION_SECRET',
  // Not secret, but a tool has no business knowing where this deployment keeps
  // its database, its documents or anybody else's workspace.
  'DATABASE_FILE', 'STORAGE_DIR', 'STORAGE_ORIGIN', 'SEED_DIR', 'LEGAL_DIR',
  // Identity and plan ids. `EMAIL_FROM` in particular: an outreach draft that
  // picked up this product's sender address would be a draft that sends from
  // the wrong place.
  'EMAIL_FROM', 'BILLING_PLAN_RAISEROOM', 'BILLING_PLAN_FIRM',
  'BASE_URL', 'DEMO_SEED',
  // A real person's name and address. EDGAR requires it of the one skill that
  // calls EDGAR, and `src/api/seedkit.js` hands it to exactly that skill. It
  // is listed here so the other ten never inherit it: the comment below said
  // "at most SEC_USER_AGENT" while every tool was in fact getting it from the
  // environment, which is not the same promise.
  'SEC_USER_AGENT',
]);

/** The shape of a credential, for the ones nobody remembered to list. */
export const SECRETISH = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|PRIVATE|SESSION|COOKIE|DSN|CONNECTION_STRING)/i;

/**
 * The environment a child gets: this process's, minus what is ours.
 *
 * Used by both `findPython` and the runner, deliberately. When the probe ran
 * under a different environment than the runs did, the probe passed on a host
 * where every run then failed — which is the worst of the two possible bugs,
 * because it produces a Run button that is confidently broken.
 */
export function childEnv(extra = {}) {
  const out = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (WITHHELD.includes(name)) continue;
    if (SECRETISH.test(name)) continue;
    out[name] = value;
  }
  out.PYTHONDONTWRITEBYTECODE = '1';
  out.PYTHONIOENCODING = 'utf-8';
  out.PYTHONPATH = '';
  // Last: what the caller decided this tool may see. Today that is at most
  // SEC_USER_AGENT, which EDGAR requires and which is not a secret — it is a
  // name and an address, published on every request.
  return { ...out, ...extra };
}

/**
 * Whether a Python that can run these tools is on this host.
 *
 * Asked once, at startup, by `server.mjs` — so that a deployment without Python
 * leaves the runner null and every page says so in a sentence, which is the
 * same thing the advisor, the translator and the payment provider do. The
 * alternative is a Run button that fails the first time somebody presses it.
 *
 * `python3` first because that is what the README documents and what a Linux
 * container has; `python` second because that is what a Windows install puts on
 * PATH. Nothing else is tried: a host where neither works has no Python, and
 * guessing at paths would be how a deployment ends up running an interpreter
 * nobody chose.
 */
export function findPython({ candidates = ['python3', 'python'], probe = spawnSync } = {}) {
  for (const command of candidates) {
    const result = probe(command, ['-I', '-c', 'import sys; print(sys.version_info[0], sys.version_info[1])'], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true,
      // The same environment and the same flags a real run gets. A probe that
      // is easier to satisfy than a run is a probe that lies.
      env: childEnv(),
    });
    if (result.error || result.status !== 0) continue;
    const [major, minor] = String(result.stdout).trim().split(/\s+/).map(Number);
    if (major === 3 && minor >= 8) return { command, version: `3.${minor}` };
  }
  return null;
}

/**
 * @param {object} options
 * @param {string} options.command       the interpreter, from `findPython`
 * @param {string} [options.skillsDir]   where the vendored skills are
 * @param {string} [options.version]     what `findPython` reported, for the audit row
 * @param {number} [options.timeoutMs]
 */
export function pythonSeedkitRunner({
  command,
  skillsDir = SKILLS_DIR,
  version = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  spawn = spawnSync,
} = {}) {
  if (!command) {
    throw new SeedkitRunnerError('no_interpreter',
      'pythonSeedkitRunner needs an interpreter. Use findPython() and leave the runner null when it '
      + 'returns nothing.', 500);
  }

  return {
    id: 'python3-seedkit-v1',
    version: '2026-12-07',
    interpreter: command,
    pythonVersion: version,
    skillsDir,

    run({ skill, tool, argv = [], dir, env = {}, timeoutMs: perCall = timeoutMs }) {
      // `skill` and `tool` come from the catalogue, so this is not the check
      // that stops a request choosing a script — `src/api/seedkit.js` looks
      // both up by key before it gets here. It is the check that a vendored
      // file is actually present, which is the realistic failure: somebody
      // clones without the submodule, or a deploy copies `src/` and forgets
      // `.claude/`.
      const script = resolve(join(skillsDir, skill, tool));
      const root = resolve(skillsDir);
      if (script !== root && !script.startsWith(root + sep)) {
        throw new SeedkitRunnerError('tool_outside_skills',
          `"${skill}/${tool}" is not inside the skills directory.`, 500);
      }
      if (!existsSync(script)) {
        throw new SeedkitRunnerError('tool_missing',
          `${skill}/${tool} is not on this host. The skills are vendored at .claude/skills; a deployment `
          + 'that copies only src/ will not have them.', 500);
      }
      if (!dir) {
        throw new SeedkitRunnerError('no_workspace', 'a run needs a workspace directory', 500);
      }

      const started = Date.now();
      const result = spawn(command, [
        // `-I` is isolated mode: no site-packages the host happens to hold, no
        // `PYTHONPATH`, and — the one that matters — the script's own directory
        // is still on the path but the *current* directory is not. These
        // scripts are vendored code we read; isolated mode is what makes that
        // reading sufficient.
        '-I',
        script,
        ...argv,
        // Last, and by this process rather than by anything a request touched.
        // The catalogue refuses `--dir` as a declared argument so that this is
        // the only place it is ever set. argparse takes the last occurrence of
        // an option, so even a `--dir` that somehow reached `argv` would lose
        // to this one.
        '--dir', dir,
      ], {
        encoding: 'utf8',
        timeout: perCall,
        killSignal: 'SIGKILL',
        maxBuffer: MAX_OUTPUT_BYTES,
        windowsHide: true,
        // Not the workspace and not the skills directory: a tool is given its
        // paths absolutely and has no business resolving anything against where
        // it was started from.
        cwd: root,
        env: childEnv(env),
      });

      const ms = Date.now() - started;

      if (result.error) {
        // ETIMEDOUT arrives here rather than as a status, and it is the one
        // failure a founder can act on: the tool was reading from a public feed
        // and the feed did not answer. Said plainly, with the limit named.
        if (result.error.code === 'ETIMEDOUT' || result.signal === 'SIGKILL') {
          throw new SeedkitRunnerError('tool_timed_out',
            `${skill} did not finish within ${Math.round(perCall / 1000)} seconds and was stopped. `
            + 'Nothing it had not already written was saved. The two skills that read from a public feed '
            + 'are the ones this happens to; asking for fewer pages is usually enough.', 504);
        }
        if (result.error.code === 'ENOBUFS') {
          throw new SeedkitRunnerError('tool_output_too_large',
            `${skill} printed more than this page will read back. Ask for fewer pages.`, 502);
        }
        throw new SeedkitRunnerError('tool_failed_to_start',
          `${skill} could not be run: ${result.error.message}`, 502);
      }

      const stdout = String(result.stdout ?? '');
      const stderr = String(result.stderr ?? '');

      // Parsed here rather than at the call site, so that every caller gets the
      // same answer about whether a run produced data. A tool asked for `--json`
      // that printed prose is not an error — `--json` is accepted by most of the
      // eleven and not all, and this file does not keep a list that upstream can
      // change underneath it.
      let json = null;
      const trimmed = stdout.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try { json = JSON.parse(trimmed); } catch { json = null; }
      }

      return assertResult({
        code: result.status ?? 1,
        stdout,
        stderr,
        json,
        ms,
        truncated: stdout.length >= MAX_OUTPUT_BYTES || stderr.length >= MAX_OUTPUT_BYTES,
      });
    },
  };
}
