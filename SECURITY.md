# Security policy

## Reporting a vulnerability

Please report privately via GitHub: **Security → Report a vulnerability** on this repository. Do not open a public issue. We aim to reply within 7 days.

## How boards are protected (static build)

- A board link is `/app/#<boardId>`. The id is 22 random characters (~130 bits) and lives in the URL fragment, which browsers never send to a server.
- Peers find each other through a y-webrtc signaling server (by default our own, `apps/signaling`, a Cloudflare Worker that logs nothing). The room name sent to it is a SHA-256 hash, and all signaling is encrypted with a key derived from the board id. Data between peers goes over WebRTC (DTLS).
- **Anyone with the link can edit.** There are no read-only roles until the optional self-hosted server exists. Treat links like passwords.
- Remote records are validated with the zod schema before use. Board text is never rendered as HTML.
