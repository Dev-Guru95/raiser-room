# RaiseRoom.
#
# One stage, because there is nothing to build: the product is ES modules with
# no dependencies and no transpilation, so a build stage would copy files from
# one image to another and call it a pipeline.
#
# WHAT THIS IMAGE DOES NOT CONTAIN
#
# No Chromium. Documents are generated as HTML and rendered to PDF by a separate
# step that is not wired in yet; adding a browser here would triple the image
# for a capability nothing calls. When PDF rendering is wired up it belongs in
# its own image with its own memory limit, because a renderer that runs out of
# memory should not take the web process down with it.
#
# WHAT IT DOES CONTAIN THAT IS NOT NODE, AND WHY
#
# `python3`, for the eleven Seed skills at /org/:org/raise. They are vendored,
# unchanged, from Jakeschincariol/seed-skill, and they are standard-library
# Python: nothing to pip install, no wheel to build, no C extension.
#
# `python3`, NOT `python3-minimal`. That was tried, to save about twenty
# megabytes, and it does not work: Debian's minimal package is minimal in the
# literal sense and ships without `json`, which every one of the eleven tools
# imports. The build check below is what caught it, in a deploy that therefore
# did not happen.
#
# `ca-certificates` because two of the eleven reach public HTTPS endpoints —
# the App Store feeds and SEC EDGAR — and Python, unlike Node, has no CA
# bundle of its own. Without this package the Competitor Scout fails with
# CERTIFICATE_VERIFY_FAILED and nothing else in the product is affected, which
# is the kind of failure that gets found by a customer rather than by a build.
#
# It is genuinely optional. Take the apt-get layer out and the image is what it
# was; `server.mjs` then finds no interpreter, leaves that socket null, and
# every page under /org/:org/raise says so in a sentence while the rest of the
# product does not notice. That is the same contract the advisor, the translator
# and the payment provider have, and it is the reason this is a line in a
# Dockerfile rather than a dependency in a manifest.

FROM node:22-bookworm-slim

# One apt layer, with the lists removed in the same RUN so they do not survive
# into the image. Not pinned to a Python version: bookworm ships 3.11 and the
# toolkit asks for 3.8 or later, so the distribution's own package is the right
# amount of specificity.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# node:sqlite is behind a flag in 22.x. It is set here rather than in the start
# command so that `docker exec … node tools/usage.mjs` works without anybody
# having to remember it.
ENV NODE_OPTIONS=--experimental-sqlite \
    NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0

WORKDIR /app

# package.json alone first. It changes rarely, so the layer below it is reused
# on every deploy that only changes source — which is every deploy.
COPY package.json ./

COPY src ./src
COPY db ./db
# The landing page, read from disk per request by src/web/landing.js. Without it
# `/` falls back to the sign-in page — which is a quiet failure, not a loud one,
# so it is copied here rather than left to a volume mount somebody forgets.
COPY docs/landing ./docs/landing
# The identity artwork: the tab icon, the home-screen icons and the mark in the
# top bar. Served by the application for the same reason the fonts are — a page
# that fetches its own logo from somewhere else tells that somewhere else who is
# reading a diligence file and when.
COPY assets/brand ./assets/brand
COPY tools/fonts ./tools/fonts
COPY tools/usage.mjs ./tools/usage.mjs
# The operational commands, in the image because that is where /data is mounted.
# A backup taken from the host would have to reach inside a volume; taken from
# in here it is just a path. `tools/watch.mjs` stays out deliberately — it is run
# from outside against the public URL, so that it exercises TLS and the proxy
# rather than the loopback interface they hide.
COPY tools/backup.mjs ./tools/backup.mjs
COPY tools/restore.mjs ./tools/restore.mjs
# The eleven Seed skills, as vendored and unedited. `src/seedkit/python.js`
# resolves them relative to itself, so this path is not configurable and the
# layout in the image has to match the repository's. A deployment that copies
# only `src/` gets a product whose raise pages refuse with `tool_missing` and
# say exactly that.
COPY .claude/skills ./.claude/skills
COPY server.mjs ./server.mjs

# The fonts are served by the application itself and are not optional: pages
# fetch nothing from a third party, deliberately, so that no third party learns
# who is reading a diligence file and when. An image without them renders in
# whatever the reader's browser falls back to.
RUN test -n "$(ls -A tools/fonts)" || (echo 'tools/fonts is empty — the brand faces are missing' && exit 1)

# The same check for the artwork, and for the same reason: a missing favicon is
# a 404 nobody notices, and a missing mark is a broken image in the top bar of
# every page in the product.
RUN test -f assets/brand/favicon.ico && test -f assets/brand/mark-gold-on-navy.svg \
  || (echo 'assets/brand is incomplete — the identity artwork is missing' && exit 1)

# The eleven Seed tools, checked here rather than discovered at run time by a
# founder pressing Run. Not a list kept in two places: the catalogue in
# src/domain/seedkit.js is the list, and this asks it.
RUN node -e "import('./src/domain/seedkit.js').then(async (m) => { const { existsSync } = await import('node:fs'); const missing = m.SEED_SKILLS.filter((s) => !existsSync('.claude/skills/' + s.skill + '/' + s.tool)); if (missing.length) { console.error('vendored Seed skills missing: ' + missing.map((s) => s.skill).join(', ')); process.exit(1); } console.log(m.SEED_SKILLS.length + ' Seed skills vendored'); })"

# And that the interpreter in this image can actually run every one of them.
# All eleven, not a sample: the failure this caught was a missing standard
# library module, and one tool proves nothing about another tool's imports. A
# Python that is present but cannot start is a failure the application reports
# as eleven broken tools, so it is worth the few seconds at build time.
RUN set -e; \
  for tool in .claude/skills/seed-*/[a-z]*.py; do \
    python3 -I "$tool" --help > /dev/null \
      || (echo "python3 cannot run $tool" && exit 1); \
  done; \
  echo 'all eleven Seed tools start under this interpreter'

# And that Python can verify a TLS certificate, which is not the same question.
# Checked against the CA bundle on disk rather than by making a request: a
# build that needs the network to succeed is a build that fails on a bad day
# for a reason that has nothing to do with the change being built.
RUN python3 -I -c "import ssl, sys; p = ssl.get_default_verify_paths(); \
  ok = bool(p.openssl_cafile and __import__('os').path.exists(p.openssl_cafile)); \
  print('CA bundle:', p.openssl_cafile if ok else 'MISSING'); sys.exit(0 if ok else 1)" \
  || (echo 'python3 has no CA bundle — the Competitor Scout and the Form D search would fail on TLS' && exit 1)

# Writable state. Both are mount points in any real deployment; the directory is
# created here so a container started with no volume fails on the first write
# rather than at an unpredictable later moment.
RUN mkdir -p /data /data/objects /data/seed && chown -R node:node /data
ENV DATABASE_FILE=/data/raiseroom.db \
    STORAGE_DIR=/data/objects \
    SEED_DIR=/data/seed \
    LEGAL_DIR=/data/legal

# Never root. An uploaded file is bytes from the internet sitting on this
# filesystem, and the process that writes it should not be able to write
# anywhere else.
USER node

EXPOSE 8080

# Against the application's own readiness endpoint, which runs a query rather
# than reporting that the process is up. A check that passes the moment the
# container starts tells you nothing you did not already know — see
# src/web/health.js.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# No init process and no process manager. The server handles SIGTERM itself and
# closes the listener before exiting, so a request in flight finishes instead of
# being cut off mid-write — wrapping it in something that kills on the first
# signal would undo that.
CMD ["node", "server.mjs"]
