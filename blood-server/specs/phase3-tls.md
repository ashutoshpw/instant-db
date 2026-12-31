# Phase 3: Blood TLS (HTTPS listener)

## Goal

Serve HTTPS alongside the existing plain HTTP listener in `blood-server`, parity with upstream
Instant's server: one process, one handler surface, a second TLS listener on `SSL_PORT` that is
enabled only when certificate material is present. No route, protocol, or storage changes.

## Upstream behavior (`instant/core.clj`, `ring.adapter.undertow`)

- Plain listener is always on: `PORT` env, default 8888.
- HTTPS is enabled **iff** the file `dev-resources/certs/dev.jks` exists; then Undertow gets
  `:ssl-port (config/get-server-ssl-port)` (env `SSL_PORT`, default 8889), `:keystore
  "dev-resources/certs/dev.jks"`, `:key-password "changeit"`. A missing file means no HTTPS
  listener at all — not an error. An unreadable/broken keystore fails server startup.
- The HTTPS listener shares the same Ring handler: identical routes and behavior over TLS.
- Upstream negotiates JVM-default TLS (1.2+), JKS keystore with password.

## Blood mapping (pinned toolchain 0.0.26)

Blood's std `Net` is plaintext TCP only. TLS comes from packages (already vendored in the
toolchain; unaudited pre-alpha per their READMEs — accepted for this project):

- `pkg/tls` — sans-I/O TLS 1.3 + X.509. Server role: `tls.ServerIdentity.from_pem(chain_pem,
  key_pem, names)` loads a leaf-first chain (≤ 8 certs) plus an **unencrypted** key (PKCS#8
  Ed25519/P-256/P-384/two-prime-RSA, SEC1, or PKCS#1; encrypted keys are rejected) and checks
  chain links, usage constraints, and key correspondence. All three RFC 8446 §B.4 suites,
  X25519/P-256, SNI identity selection, ALPN. Server signs with Ed25519, ECDSA P-256/P-384, or
  RSA-PSS (2048–4096-bit two-prime RSA keys). No client certificates, no resumption, no 0-RTT,
  no OCSP/CRL.
- `pkg/tls.io` — socket adapter over `std.os.Fd`: `Handshake.server(server, fd, seed: [u8;32],
  now_ms, timeout_ms)` drives the server handshake; on completion yields a `Stream` with
  poll-friendly accessors (`borrow_fd`, `wants_write`, `pending_write`, `buffered_read`,
  `needs_recv`, `readable`, `is_alive`, `peer_closed`, `alpn`) and read/write of plaintext.

### Configuration (exact env contract)

| Env | Meaning | Default |
|---|---|---|
| `SSL_PORT` | TLS listener port when TLS is enabled | `8889` |
| `INSTANT_BLOOD_TLS_CERT` | PEM file: leaf-first cert chain | — |
| `INSTANT_BLOOD_TLS_KEY` | PEM file: unencrypted key matching the leaf | — |

- TLS enabled iff **both** cert and key envs are set and both files are readable. Otherwise the
  server starts plain-only, byte-identical to today (no extra output, no error).
- If either env is set but its file is missing, unreadable, or fails `ServerIdentity.from_pem`,
  startup FAILS: print `` unable to load TLS identity from <path>: <reason> `` to stderr and
  exit 1 (mirrors the existing storage-open failure style in `serve`; parity with upstream's
  keystore failure).
- Port key verification time/entropy: handshake seed is 32 fresh bytes from `std.sys.Random`
  per accepted connection; `now_ms` from `std.sys.Clock`.

### Documented deviations from upstream

1. PEM cert chain + PEM key files instead of a JKS keystore; no keystore password env (Blood
   TLS rejects encrypted keys). Upstream's hardcoded `dev.jks`/`changeit` dev convenience is
   replaced by explicit env paths.
2. TLS 1.3 only (upstream JVM negotiates TLS 1.2+).
3. No client-certificate authentication (upstream Undertow sets `SslClientAuthMode` only for
   mutual-TLS deployments; Instant does not require it).
4. Upstream's `:test` env SSL default (8887) is lein-mode only and is not replicated.

## Where it hooks in (`blood-server/server.blood` on this base)

Current shape: `serve(port)` (:28) opens ONE listener via `http.listen_on` (:31), registers it
with a `std.sys.Poll` poller under `Token { raw: 0 }` (:34–35), then a single event loop drives
`accept_ready` (drains the listener, pushes `Conn` rows with `next_token` starting at 1, :66+),
`handle_conn_event` (raw-fd recv/send per conn), and `flush_and_reap`. `Conn` (:6) holds
`raw: i32` fd, token, inbuf/outbuf, upgraded, session, closed flags.

Requirements (normative):

- **R1 — plain path untouched:** with TLS envs absent, behavior, output, and the fd/token
  layout of the plain listener are unchanged. The startup line
  `instant-blood listening on 0.0.0.0:$port` stays; when TLS is on, add a second line
  `instant-blood listening on 0.0.0.0:$ssl_port (tls)`.
- **R2 — one loop, two listeners:** when enabled, the TLS listener is registered in the SAME
  poller and drained by the SAME event loop. Its token must NOT collide with the conn token
  space (listener 0, conns ≥ 1) — pick and disclose a marker (e.g. `u64` max).
- **R3 — same handler surface:** a TLS connection, once the handshake establishes, behaves
  exactly like a plain connection: same `Conn`/Store/routing/limits, same WebSocket upgrade
  support. No route changes; plaintext HTTP parsing must never see TLS record bytes.
- **R4 — handshake gating:** the TLS handshake completes before any HTTP bytes are processed;
  seed = 32 fresh `Random` bytes per accept; handshake timeout 10 s; any handshake error,
  alert, timeout, or SNI that matches no loaded identity closes the TCP connection with no
  HTTP response. Plaintext HTTP sent to the TLS port is such a failure.
- **R5 — ALPN:** offer/select `http/1.1`. A client that sends no ALPN is accepted (HTTP/1.1
  assumed). Other negotiated protocols: accept the connection (protocol discrimination is not
  a v1 concern) — record the negotiated value, keep serving HTTP/1.1 semantics.
- **R6 — write/close semantics:** outgoing plaintext goes through the `Stream` write path
  (`wants_write`/`pending_write` drive poll interest); on connection close, send
  `close_notify` best-effort; `peer_closed`/`is_alive` feed the existing reap path.
- **R7 — TLS connections live in the same conn table** as plain connections and count against
  the same limits (there is no separate TLS cap).
- **R8 — restart persistence:** a server restarted with the same envs serves both listeners
  again (the integration restart path must keep working).

Implementation notes (non-normative): `Conn` likely grows a plaintext/TLS variant enum; the
TLS conn keeps its `Stream` alongside the raw fd used for poll registration
(`Stream.borrow_fd`). Interest updates: readable when `needs_recv()` or handshake wants read;
writable when `wants_write()`. Verified API names (toolchain 0.0.26): identity/config —
`tls.ServerIdentity.from_pem(chain_pem, key_pem, names)` and `tls.ServerConfig { identities,
fallback, alpn, suites, groups }` (`pkg/tls/server_config.blood` / `types.blood`), then
`tls.TlsServer.from_config(cfg)` (`pkg/tls/handshake/server.blood:41`); socket path —
`tls_io.Handshake.server(server, fd, seed, now_ms, timeout_ms)` → `Stream`
(`pkg/tls/io/stream.blood:85`). For the hermetic in-suite test, drive the sans-I/O roles
directly: `tls.TlsHandshake.client(cfg, seed, now)` (`pkg/tls/handshake.blood:852`) against
`TlsServer.handshake(server, seed)` → `ServerHandshake.step(rx, tx)` (`handshake/server.blood`
:57/:542), swapping buffers in memory — no sockets needed.

## Package manifest

`blood-server/package.blood` gains direct deps (the server imports them directly; existing
`Grant { via: ["http", "tls" | "tls.io"], ... }` lines stay — they cover the http package's
transitive use):

```
Dep { name: "tls", source: .Blood, caps: [.Fs] }
Dep { name: "tls.io", source: .Blood, caps: [.Fs, .Net] }
```

Then `blood pkg lock` (pin the same rev as `http`, `5e39bf1df33b6f948a10ad29dc8060682bf0233d` /
tag v0.0.26). `serve` already declares `std.sys.TlsRoots` in its needs.

## Test fixtures

Commit a static self-signed pair under `blood-server/testdata/tls/` (generate once with
openssl at task time, commit both files):

```
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem \
  -days 36500 -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1" \
  -addext "keyUsage=digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth"
```

RSA-2048 (two-prime) exercises the RSA-PSS signing path; `-nodes` yields the unencrypted
PKCS#8 key `ServerIdentity.from_pem` requires; SANs cover both `localhost` and `127.0.0.1`
client name forms.

## Testing

- **In-suite (hermetic, no network):** one new test file `blood-server/tls_tests.blood` with a
  focused set (not `@tag("postgres")` — no DB involved; convention of plain tests like
  `cel_tests.blood`): load `testdata/tls/{cert.pem,key.pem}` through
  `ServerIdentity.from_pem`, build the server config, and run a FULL in-process TLS 1.3
  handshake connecting the server role and a client role (`ClientConfig { server_name:
  "localhost", roots: TrustStore.from_pem(cert.pem), alpn: ["http/1.1"] }`) through in-memory
  buffers; assert establishment, ALPN agreement, a plaintext seal/open round trip, and that a
  client offered `server_name: "127.0.0.1"` also establishes (IP SAN). Also assert
  `from_pem` rejects a mismatched key pair (tamper the key) with a `ServerConfigError`.
- **Gate script:** `scripts/test.sh` additionally exports
  `SSL_PORT=$((port+1))`, `INSTANT_BLOOD_TLS_CERT=$root/testdata/tls/cert.pem`,
  `INSTANT_BLOOD_TLS_KEY=$root/testdata/tls/key.pem` for the long-running server, so every
  gate exercises the TLS listener. Keep the /health wait on the plain port; after
  `live.mjs`, run `INSTANT_BLOOD_SSL_PORT=$ssl_port node tls.mjs`.
- **Integration (`blood-server/integration/tls.mjs`, new):** node script against
  `https://127.0.0.1:$INSTANT_BLOOD_SSL_PORT` with `rejectUnauthorized: false` and
  `server: "localhost"`: (a) `GET /health` → 200; (b) a real write+fetch round trip through
  the TLS listener (raw `https.request` POST to the runtime/session route or the admin
  transact route used by other integration scripts — follow their conventions); (c) a body
  large enough to span multiple TLS records (≥ 64 KB) round-trips intact (record
  fragmentation/reassembly); (d) a plaintext `net.connect` to the TLS port gets closed
  without a response (send `GET /health HTTP/1.1\r\n\r\n` raw, expect connection close or
  TLS alert, never a 200).
- **restart.mjs on this branch: do not modify** — TLS is exercised on the first server only.

## Known gaps (documented, follow-up candidates)

- TLS 1.2 clients cannot connect (upstream JVM accepts them).
- No session resumption / 0-RTT; every connection pays a full handshake.
- No OCSP stapling, no client-cert auth, no SNI-based multi-identity (one identity per server).
- `pkg/tls` is unaudited pre-alpha (see its README); production traffic should still terminate
  TLS at a proxy until audited.

## Tasks (strictly sequential on `feat/blood-tls`; full gate before commit+push)

- **T1 — TLS listener + end-to-end proof.** Everything above: manifest deps, env/identity
  loading in `serve`, second listener + handshake/stream integration in the poll loop, close
  semantics, fixtures, `tls_tests.blood`, `test.sh` wiring, `integration/tls.mjs`. Gate green
  (baseline recorded on the branch first; finish with baseline + new tests passing, 0 failed /
  0 refused; server + TLS listener on the gate ports; live + tls + restart integration ok).
  One focused commit: `feat(blood): TLS listener on SSL_PORT (phase 3 tls)`.

## Testing conventions

- Gate from `blood-server/`:
  `BLOOD_NO_VERDICT_CACHE=1 BLOOD_CC=clang-18 INSTANT_BLOOD_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_tls_test INSTANT_BLOOD_MIG_DB_URL=postgres://instant_blood:instant_blood@127.0.0.1:5433/instant_blood_tls_mig_test INSTANT_BLOOD_PORT=8911 ./scripts/test.sh`
  (gate TLS port is then 8912; DBs `instant_blood_tls_*` only).
- Never read or modify upstream `.clj` sources during implementation; this spec is the
  contract. Blood 0.0.26 quirks: `let mut` locals rejected; `catch` binds tighter than `==`;
  moved locals need `.clone()` in struct literals; `$$` escapes a literal `$` in Blood strings.
