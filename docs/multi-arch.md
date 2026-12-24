# x86 + ARM servers (linux/amd64 + linux/arm64)

FAIRSVIA's server stack runs on both x86 (Intel/AMD) and ARM (AWS Graviton,
Oracle Ampere, Google Axion) servers. ARM instances typically cost about 20%
less per hour than the matching x86 size (AWS quotes up to 40% better
price-performance for Graviton). This page says what was changed, what was tested and how,
and what is still unverified. Work done 2026-12-08 on branch `feat/multi-arch`.

## What changed

| Piece | Before | Now |
| --- | --- | --- |
| PostgreSQL + PostGIS | `postgis/postgis:16-3.4` (amd64 only; every newer `postgis/postgis` tag is too) | `imresamu/postgis:16-3.4.3-bullseye`, pinned by digest, amd64 + arm64 |
| Backend production image | built for the host only | `docker buildx` builds amd64 + arm64; the compile stage runs on the builder's own CPU |
| CI | no image build | `images` job: platform check of every compose image, amd64 + arm64 build, arm64 smoke test |
| ARM test stack | none | `infra/docker-compose.arm64-test.yml` (compose project `fairsvia-arm64`, port 3290) |

Nothing else needed changing:
- All the other images are already published for both: node, redis, OSRM,
  Nominatim, stripe-cli, cloudflared, adminer, nginx, certbot and the
  monitoring images. `tools/multi-arch/check-images.sh` checks this, and CI
  re-checks it on every push.
- Password hashing is `bcryptjs` (pure JavaScript).
- Prisma picks its engine for the CPU it is installed on. The runtime image
  runs `npm ci` + `prisma generate` per platform, so it gets
  `libquery_engine-linux-arm64-openssl-3.0.x` on ARM. No `binaryTargets` are
  needed.
- The Android apps are unaffected; they already ship a separate `arm64-v8a` APK.

### Why this PostGIS image

The official image is amd64-only. `imresamu/postgis` is published by Imre
Samu, a maintainer of the official `postgis/docker-postgis` images, as
multi-arch builds of the same recipe. The `16-3.4.3-bullseye` tag was chosen
to match what runs today exactly:

| | old (`postgis/postgis:16-3.4`) | new (`imresamu/postgis:16-3.4.3-bullseye`) |
| --- | --- | --- |
| PostgreSQL | 16.4 (pgdg110+2) | 16.4 (pgdg110+2) |
| PostGIS | 3.4.3 | 3.4.3 |
| OS / glibc | Debian 11 / 2.31-13+deb11u11 | Debian 11 / 2.31-13+deb11u11 |

The OS and glibc match matters: the database uses the `en_US.utf8` collation,
which comes from glibc. If glibc changes, text indexes can silently
mis-order. The same glibc means existing data volumes are safe to reuse.

The image is pinned by digest, so it cannot change underneath us. If we ever
stop trusting the publisher, the fallback is our own image:
`postgres:16-bullseye` (official, multi-arch) plus `postgresql-16-postgis-3`
from apt.postgresql.org.

## What was tested (2026-12-08, on this x86 box)

ARM runs here under QEMU emulation (`binfmt` `qemu-aarch64`). That proves
correctness, not speed: emulated timings are several times slower than a real
ARM server and say nothing about real performance.

| Test | Result |
| --- | --- |
| New PostGIS image on a `pg_basebackup` copy of the dev DB (x86) | starts cleanly; all rows; collation 2.31 = 2.31; `amcheck` passes 254/254 btree indexes (with heap check) |
| The same x86 data files opened by the **arm64** image | starts; all rows; 254/254 indexes pass |
| Backend production image built for arm64 | builds (about 5 min here); 326 MB |
| arm64 stack (`docker-compose.arm64-test.yml`) | all containers `aarch64`; Prisma arm64 engine; 28/28 migrations from scratch; health ok |
| `tools/fake-driver-simulator/full-ride.mjs` against the arm64 stack | **FULL RIDE OK**: match, offer, ride, payment split, tip, ratings, ledger, withdrawal, admin refund + clawback |
| Email sign-in on arm64 | code issued, account created with no phone |
| Backend unit tests on arm64 (`aarch64` node container, arm64 Prisma engine) | **611/611 pass** (57 suites, 131 s emulated) |
| Backend e2e tests on arm64, against the arm64 PostGIS + Redis | **131/131 pass** (23 suites, 274 s emulated) |
| One `buildx` call for `linux/amd64,linux/arm64` (what CI runs) | both built; amd64 half: x86_64, Prisma `debian-openssl-3.0.x` engine, app loads |
| Dev stack switched to the new PostGIS image (backup first) | x86_64; 451 users / 163 trips intact; collation matches; `full-ride.mjs` with a real Stripe test card passes |
| CI smoke-test command on the arm64 image | passes locally |

## Not yet verified

- **A real ARM server.** Everything above is emulated. Before going live, run
  the same checks on one small Graviton/Ampere instance: the arm64 test stack,
  `full-ride.mjs`, then a load test (`make load-ride`) for real numbers.
- **OSRM and Nominatim with real map data on ARM.** Their images are
  multi-arch, but map processing (`osrm-extract`, Nominatim import) was not
  run on ARM: it takes hours. Prepare map data on the ARM server itself; the
  preprocessed files are not guaranteed to be portable between CPUs.
- **The CI `images` job** has been written and its smoke command run locally,
  but it has not run on GitHub yet (the branch is not pushed).

## How to

Build the production backend for both CPUs (needs QEMU on an x86 builder:
`docker run --privileged --rm tonistiigi/binfmt --install arm64`, which
changes a host-wide kernel setting):

    docker buildx build --platform linux/amd64,linux/arm64 \
      -f backend/Dockerfile.prod backend            # add --push -t <registry>/fairsvia-backend:<tag> to publish

Run the arm64 test stack and the ride simulation:

    docker buildx build --platform linux/arm64 -f backend/Dockerfile.prod \
      -t fairsvia-backend:prod-arm64-test --load backend
    docker compose -p fairsvia-arm64 -f infra/docker-compose.arm64-test.yml up -d
    (cd tools/fake-driver-simulator && BASE_URL=http://localhost:3290/api/v1 \
      WS_URL=http://localhost:3290 node full-ride.mjs)
    docker compose -p fairsvia-arm64 -f infra/docker-compose.arm64-test.yml down -v

Check every compose image supports both CPUs: `tools/multi-arch/check-images.sh`.

### Moving the database from an x86 server to an ARM server

Use `pg_dump` / `pg_restore` (`make backup-db`, `infra/backup/`). That is the
supported path between CPU types. Copying the raw data directory did work in
the test above, but PostgreSQL does not guarantee it across architectures, so
keep it as a fallback only.

### Gotchas

- Under emulation only, Redis 7 exits at start-up on a false alarm about an
  old ARM64 kernel bug. The test stack passes `--ignore-warnings
  ARM64-COW-BUG`. Do not copy that to a real ARM host.
- This Docker uses the containerd image store, so one tag holds several
  platforms. `docker run --platform linux/arm64 X` adds arm64 content to tag
  `X`. If a tag ends up with only arm64 content, later plain `docker run X`
  runs it emulated, with a warning. Fix with `docker pull --platform linux/amd64 X`.
