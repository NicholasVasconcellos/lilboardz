# Quiz results on phones: trust (issue #174, item 1)

Decision: phones keep computing quiz feedback and the leaderboard themselves. Host-signed results are not
added now. The board is the authoritative result.

## Threat model today

- Any peer with the join link can write any key of the engage doc (00, 3.5): session, published defs (including
  `correct` after the reveal), `revealed`, `closedAt`, answers and stamps.
- Bridges (host tab, co-hosts, MCP) sign stamps with an HMAC keyed by the board id (`stampAuth.ts`). Phones never
  get the board id, so they cannot check stamps; they read every well-formed stamp (`StampCheck.seal` unset).
- The board snapshot (`props.results`) is computed by bridges from signed stamps only. A participant cannot change
  it. Exports and the board leaderboard read the board.
- What a participant can do:
  - Change their own phone's screen (dev tools). No signature scheme stops this: the phone runs their code.
  - Write raw Yjs updates (fake stamps, a different `correct`, `revealed`) that change what other phones show:
    feedback, "your total", the phone leaderboard. The board and the room screen stay right.
- Same class as the rest of engage: integrity is courtesy-level for v1 (00, 5.8; 08, 9). The editor help says
  "Scores are for fun. A player with developer tools can cheat."

## Why host-published results don't help on their own

Results written into the engage doc are just more keys any peer can overwrite. A host public key stored in the
session or def has the same problem: an attacker replaces the key and signs their own results.

## What a real fix needs

1. A trust root outside the engage doc: the host's public key (or its hash) in the join link,
   e.g. `/join/#<engageId>.<pubkey>`. QR gets longer; old links have no key (show results unverified).
2. Asymmetric signing (Ed25519). The current HMAC key cannot go to phones: anyone holding it can forge stamps.
3. One signing key for all bridges of a board (co-host tabs and MCP), e.g. an Ed25519 seed derived from the board
   id, so every bridge signs the same way without a key exchange.
4. Sign everything a phone shows as fact, not just results: the published def (`correct` at reveal), `revealed`,
   state, and the results snapshot, bound to session id, activity id and revision. Otherwise a peer rewrites
   `correct` and the phone recomputes.
5. Phones verify and prefer the signed snapshot; fall back to local computation only with a visible "unverified"
   mark, or show nothing.
6. Crypto: WebCrypto Ed25519 (recent Chrome, Safari 17+, Firefox 129+) or a small MIT library; Node `crypto` for
   MCP. Check bundle size of the join entry.
7. Limit that stays: a peer can still delete signed keys; phones then show "no result" instead of a wrong one.

This is a design change across the join link, every bridge and every kind that hides data until reveal, so it is
a later plan (00, 5.8 "Signed responses are a later plan"), not a bug fix.
