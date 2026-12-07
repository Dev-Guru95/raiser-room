/**
 * The email provider, implemented against the one the owner opened an account
 * with.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHY THERE IS A VENDOR NAME IN THIS FILE, AND NOWHERE ELSE
 *
 * The same exception `src/billing/whop.js` and `src/advisor/anthropic.js` are:
 * this is the adapter, it is named after what it adapts, and nothing imports it
 * except `server.mjs`. Everything else in `src/` knows only
 * `src/email/interface.js`.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * THE REQUEST
 *
 *   POST {apiBase}/email
 *   X-Postmark-Server-Token: <the server token>
 *   { From, To, Subject, TextBody, HtmlBody?, Tag?, MessageStream }
 *
 * The token goes in a header and never in the URL or the body — a URL is
 * written to an access log at both ends, and a token in one is a token to
 * rotate. `test/vendors.test.js` asserts that.
 *
 * `MessageStream` is the one field with no counterpart in the contract, and it
 * matters: the provider separates transactional mail from broadcast mail, and a
 * password reset sent down a broadcast stream arrives with an unsubscribe
 * footer and damages the reputation of the mail that must arrive. The default
 * here is the transactional stream.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHO IT IS FROM
 *
 * The contract has no `from`, because no call site should be choosing one. It
 * is configuration, it is required, and a missing one is refused at
 * construction rather than discovered on the first reset at two in the morning.
 *
 * The address must be one the provider has verified — a sender signature, or
 * any address at a domain whose DKIM and Return-Path records are published.
 * Until those records exist the provider refuses every send with a sentence
 * naming the sender, which is the single most likely failure on the first real
 * attempt. See `sender_unverified` below.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT IS CONFIRMED AND WHAT IS NOT
 *
 * Confirmed from the provider's published API documentation: the path, the
 * header name, the field names, the message stream, that a success carries
 * `MessageID`, and that a failure carries a numeric `ErrorCode` beside a human
 * `Message`.
 *
 * NOT confirmed: the complete numeric error table. Two codes are relied on
 * here — 406 for a recipient the provider will not send to again, and 10 for a
 * bad token — and everything else deliberately falls through to
 * `provider_refused` carrying the provider's own sentence, rather than being
 * guessed at and mapped wrongly. A wrong mapping here is worse than none: it
 * turns a configuration problem into "undeliverable address" and sends somebody
 * looking at the customer's inbox instead of their own DNS.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * WHAT A RETURN MEANS
 *
 * That the provider accepted the message. Not that it arrived. There is no
 * delivery state in this product, by the decision recorded in
 * `src/email/interface.js`, and this adapter does not invent one: a bounce is
 * visible in the provider's dashboard and nowhere in here.
 */

import { assertMessage, EmailProviderError } from './interface.js';

/** The provider's API. */
export const DEFAULT_API_BASE = 'https://api.postmarkapp.com';

/**
 * The transactional stream. Account mail belongs here and not on a broadcast
 * stream, which carries an unsubscribe footer and is reputationally separate.
 */
export const DEFAULT_STREAM = 'outbound';

/** The provider will not send to this address again: it bounced or complained. */
const INACTIVE_RECIPIENT = 406;

/** The token is wrong, missing, or belongs to a server that no longer exists. */
const BAD_TOKEN = 10;

/**
 * Build the provider.
 *
 * @param {object}   config
 * @param {string}   config.serverToken  the Server API token. Server-side only.
 * @param {string}   config.from         a verified sender address.
 * @param {string}  [config.stream]      message stream. Transactional by default.
 * @param {string}  [config.replyTo]     where a reply goes, when it is not `from`.
 * @param {string}  [config.apiBase]
 * @param {Function}[config.fetchImpl]   injected in tests; the global otherwise.
 */
export function postmarkEmailer({
  serverToken,
  from,
  stream = DEFAULT_STREAM,
  replyTo = null,
  apiBase = DEFAULT_API_BASE,
  fetchImpl = undefined,
} = {}) {
  if (!serverToken) {
    throw new EmailProviderError('no_server_token',
      'an email provider needs its server token; leave the emailer null in server.mjs rather than '
      + 'configuring half of one — the reset page then says so plainly, which is true');
  }
  if (!from) {
    throw new EmailProviderError('no_sender',
      'an email provider needs a verified sender address — the contract carries no `from`, because '
      + 'no call site should be choosing who the product is from');
  }

  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));

  return {
    id: 'postmark-v1',
    version: '2026-10-20',

    async send(message) {
      // Shape first. The caller already checked it, and checking again here is
      // what makes this adapter interchangeable with `src/email/fake.js`
      // rather than merely similar to it.
      assertMessage(message);

      const { to, subject, text, html, tag } = message;

      let res;
      try {
        res = await doFetch(`${apiBase}/email`, {
          method: 'POST',
          headers: {
            'X-Postmark-Server-Token': serverToken,
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            From: from,
            To: to,
            Subject: subject,
            TextBody: text,
            ...(html ? { HtmlBody: html } : {}),
            ...(replyTo ? { ReplyTo: replyTo } : {}),
            ...(tag ? { Tag: String(tag) } : {}),
            MessageStream: stream,
          }),
        });
      } catch (err) {
        // The provider was not reached. On the reset path the caller swallows
        // this deliberately, so that the form answers identically whether or
        // not the address has an account.
        throw new EmailProviderError('provider_unavailable',
          `the email provider could not be reached (${err?.code ?? err?.message ?? 'unknown'})`);
      }

      const raw = await res.text();
      let payload = {};
      if (raw) {
        try {
          payload = JSON.parse(raw);
        } catch {
          throw new EmailProviderError('provider_unparseable',
            'the email provider answered with something that is not JSON');
        }
      }

      const code = Number(payload?.ErrorCode ?? 0);
      const said = String(payload?.Message ?? '').slice(0, 300);

      if (!res.ok || code !== 0) {
        if (code === INACTIVE_RECIPIENT) {
          throw new EmailProviderError('undeliverable',
            `the provider refused that address: ${said}`, 400);
        }
        if (code === BAD_TOKEN || res.status === 401) {
          throw new EmailProviderError('provider_unauthenticated',
            'the email provider rejected the server token — it is wrong, or it belongs to a server '
            + 'that no longer exists. Rotate it at the provider and set it in `.env`');
        }
        // The first failure a new account hits, and it is not an address
        // problem: nothing sends until the sender is verified at the provider
        // and the domain's records are published.
        if (/sender signature|from address|not confirmed|unverified/i.test(said)) {
          throw new EmailProviderError('sender_unverified',
            `the provider will not send as ${from} yet: ${said}`);
        }
        throw new EmailProviderError('provider_refused',
          `the email provider answered ${res.status}${code ? ` (code ${code})` : ''}: ${said}`);
      }

      const id = payload?.MessageID ?? null;
      if (!id) {
        // Accepted with nothing to record. A stored answer names who sent it,
        // so an acceptance nobody can refer to afterwards is not one.
        throw new EmailProviderError('provider_unparseable',
          'the email provider accepted the message without returning an id');
      }

      return { id: String(id) };
    },
  };
}
