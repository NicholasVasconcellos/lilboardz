# Privacy policy

Last updated: {LAST_UPDATED}

This policy covers the Lil Boardz site at https://lilboardz.com/, run by {OPERATOR} ("we"). If you run your own copy, you are responsible for it and this policy does not apply.

## Short version
- No account. No ads. No analytics. No cookies for tracking.
- We have no server that stores your boards. Boards live in your browser and travel directly between the people editing them.
- A few outside services help browsers find each other. They can see IP addresses.

## Where your board data goes
- **Your browser.** Boards and settings (theme, shortcuts) are saved in your browser's storage (IndexedDB and localStorage) so the app works offline. Clearing site data deletes them. Keep an export if it matters.
- **Other people on the board.** When someone opens the same board link, your browsers connect directly (WebRTC) and swap board content, your display name, cursor position and color. They can also see your IP address, as with any direct connection.
- **Anyone with the link.** The board ID in the link is the only key. Share it only with people you trust.
- **Version history.** Boards keep earlier versions inside the board, shared with everyone who has the link. Content you delete from a board can stay in its version history until that version is pruned (the oldest autosaves go first) or its name is removed and it ages out.

## Outside services we use
- **GitHub Pages** serves the site files. GitHub logs visitor IP addresses for security. See the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- **Signaling server** (`signal.lilboardz.com`, run by the Lil Boardz project on Cloudflare Workers) helps browsers on the same board find each other. It sees your IP address and a hashed room name, not the board link. The connection details it passes between browsers are encrypted with a key from the board link. It never receives board content. Our code does not log any of this; Cloudflare, as the host, handles the connection under the [Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/).
- **STUN servers** (Google and Twilio, the WebRTC library's defaults) tell your browser its public IP address so a direct connection can be made. They see your IP address.
- **Embedded sites.** A board can hold embeds (videos, Figma files, documents, web pages). Nothing is loaded from those sites until you click Open on an embed. Then your browser loads it straight from that site, which sees your IP address and may set its own cookies.

We do not sell or share personal data for advertising.

## Why (EU/UK users)
Data is used only to provide the board you asked for (GDPR Art. 6(1)(b)) and to keep the site secure (Art. 6(1)(f)). Some providers are in the US and rely on Standard Contractual Clauses or the EU-US Data Privacy Framework.

## Your rights
We hold no board data, so you control it: delete a board in the app or clear site data in your browser. For anything else, including access, correction or deletion requests, contact {PRIVACY_EMAIL}. EU/UK users can complain to their data protection authority. California residents have rights under the CCPA/CPRA; we do not sell or share personal information.

## Children
Not aimed at children under 13 (under 16 in the EU).

## Changes
We will post changes here and update the date above.
