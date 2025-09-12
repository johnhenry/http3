1) Public API surface
    •    HTTP-style client
    •    fetch()-like high-level API (Request/Response streams, AbortSignal, trailers).
    •    Lower-level Client, Connection, Stream classes (explicit connect, openStream, close).
    •    Connection pooling & origin coalescing (same cert + ALPN rules).
    •    Cookie jar integration (opt-in).
    •    HTTP-style server
    •    createServerH3((req, res) => …) mirroring Node’s http/http2 ergonomics.
    •    Request/response streaming, trailers, upgrade-style hooks for datagrams.
    •    H3-only extras
    •    Datagrams API: conn.datagrams.send()/[Symbol.asyncIterator]() for unreliable messages.  
    •    Priorities: setPriority() / Priority header handling + reprioritization frames.  
    •    0-RTT: session ticket cache + safeguards (idempotency opt-in).
    •    Connection migration: events + policy hooks (onPathChange, allowPathMigration). QUIC supports path migration by design.  
    •    Early Hints (103) helpers for servers; <link rel=preload> integration on clients.

⸻

2) Protocol correctness (wire-level must-haves)
    •    HTTP/3 core mapping (control stream, QPACK, request/response, SETTINGS, GOAWAY).  
    •    QUIC transport basics (handshake via TLS 1.3, loss recovery, flow control, version negotiation).  
    •    QPACK encoder/decoder with:
    •    Static table baseline; optional dynamic table with eviction, blocking avoidance.  
    •    Configurable table sizes and blocked streams limit.
    •    Extensible Priorities (RFC 9218):
    •    Parse/emit Priority header.
    •    Support PRIORITY_UPDATE frames; simple weight/urgency interface for users.  
    •    Datagrams (RFC 9221) negotiation & use; surface feature detection.  
    •    H3 error codes ↔ exceptions mapping; graceful shutdown via GOAWAY.

⸻

3) Transport/crypto knobs
    •    ALPN (h3, optional h3-29 for interop toggles).  
    •    TLS: cert/key loaders, SNI, client auth (mTLS) hooks.
    •    Session tickets cache (enable 0-RTT with replay protection toggles).
    •    Congestion control/CC telemetry exposure (cwnd, RTT, loss) & pacing toggles (read-only if underlying impl hides it). QUIC defines loss detection & CC.  
    •    Retry & stateless reset handling (events, counters).
    •    Path MTU discovery/DF support if available; otherwise document limits.

⸻

4) Flow control & backpressure
    •    Expose per-stream and per-connection flow control windows (read-only + tuning opts).
    •    Backpressure-aware writers:
    •    await stream.write() that pauses when peer/conn windows fill.
    •    Byte budget callbacks for advanced apps.
    •    Timeouts: handshake, headers, body inactivity; idle timeout alignment with transport.

⸻

5) API ergonomics (Node/JS developer experience)
    •    ES Modules (*.mjs), functions/classes assigned to const, top-level await, and JSDoc examples (your prefs).
    •    Streams as Web Streams (preferred) with adapters for Node streams.
    •    Familiar objects:
    •    Headers, Request, Response (WHATWG) with H3 extras (response.setPriority()).
    •    Trailer support both ways.
    •    AbortSignal everywhere; deadline helpers (withTimeout(signal, ms)).

⸻

6) HTTP semantics & limits
    •    Header casing/validation per H3; no hop-by-hop headers.
    •    Max field section size (SETTINGS_MAX_FIELD_SECTION_SIZE) enforcement & config.
    •    Method coverage (GET/POST/etc.), status codes, content encodings.
    •    Decompression (gzip/br/deflate) optional (user-land transforms).

⸻

7) Discovery & upgrade paths
    •    Alt-Svc client support (cache Alt-Svc: h3=":443" and migrate opportunistically).  
    •    “Prefer H3” dial policy with fallback to H2/H1 (if you provide a multi-version client).
    •    Protocol negotiation report: surface nextHopProtocol for debugging.

⸻

8) Observability & tooling
    •    qlog emitters (connection, transport, H3 frames) for Wireshark/qvis.
    •    Structured logs (JSON) with connection/stream IDs, path changes, 0-RTT use, retry.
    •    Metrics: per-conn/stream bytes, RTT, loss, cwnd, sent/recv frames, QPACK dynamics, priorities chosen.
    •    Debugging hooks: hex/frame dumps behind a flag.

⸻

9) Performance features
    •    Connection reuse & pooling keyed by origin + TLS session.
    •    Header compression tuning (QPACK table sizes), encoder heuristics.
    •    Zero-copy reads/writes where feasible; gather-write API for headers+body.
    •    Client-side prioritization utilities that implement RFC 9218 strategies (e.g., LCP-first). Cloudflare shows tangible wins with this.  
    •    Batching & pacing for datagrams.

⸻

10) Security & safety
    •    0-RTT replay safety guardrails (block non-idempotent methods unless explicitly allowed).
    •    Sensible TLS defaults, OCSP stapling support (if underlying stack exposes it).
    •    Limits & DoS controls: max streams, header bytes, concurrent requests, datagram rate.
    •    Strict parsing & error sanitization; propagate peer-initiated GOAWAY/RESET cleanly.

⸻

11) Interop & testing
    •    Cross-stack interop matrix (CI jobs) against at least:
    •    nghttp3/ngtcp2, quiche, msquic, aioquic servers/clients.
    •    RFC test vectors where applicable (QPACK).
    •    Fuzzing headers/frames; chaos tests (reordering, loss, migration).
    •    Golden tests for priorities & datagrams negotiation.
    •    Example apps:
    •    Static file server (prioritized CSS/JS).
    •    Chat/telemetry using datagrams + reliable streams.
    •    0-RTT demo with idempotent GET.

⸻

12) Configuration surface (per-conn & global)
    •    QUIC versions; idle timeout; max stream counts; initial flow windows.
    •    QPACK dynamic table size; blocked streams limit.
    •    Datagram enable/disable; max datagram size & rate.
    •    Prioritization policy plugin (server-side), client priority strategy.

⸻

13) Compatibility & fallbacks (optional but nice)
    •    A multi-version client that can fall back to H2/H1 using the same high-level API (so apps don’t branch).
    •    createServerAuto() that can terminate H1/H2/H3 on one port (behind a TLS terminator or a capable stack).

⸻

14) Documentation & samples
    •    Concept docs: “H3 for Node devs,” “Priorities 101,” “When to use datagrams,” “0-RTT risks.”
    •    Cookbook: file uploads (streaming), server-sent events over H3, gRPC-web-ish example (or pure gRPC if desired).
    •    Migration guides from http/http2 to your H3 APIs.
    •    Perf guides: tuning QPACK/priorities/flow windows for real sites.

⸻

15) Roadmap flags (call out explicitly)
    •    RFC coverage status:
    •    HTTP/3 core (RFC 9114): ✅ target parity.  
    •    QUIC transport (RFC 9000/9001/9002): ✅ via underlying impl.  
    •    QPACK (RFC 9204): phase 1 = static; phase 2 = dynamic.  
    •    Datagrams (RFC 9221): optional but recommended.  
    •    Extensible Priorities (RFC 9218): client+server support.  
    •    Node QUIC backend: track which engine you bind to (Node’s experimental QUIC, msquic, quiche) and expose feature flags accordingly (e.g., datagrams readiness). Example guidance from quic-go shows datagrams are negotiated separately.  
