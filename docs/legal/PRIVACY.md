# Privacy policy

Last updated: 2026-12-04

This policy covers the Lil Boardz site at https://lilboardz.com/, run by the Lil Boardz maintainer ("we"). If you run your own copy, you are responsible for it and this policy does not apply.

## Short version
- No account. No ads. No analytics. No cookies for tracking.
- We have no server that stores your boards. Boards live in your browser and travel directly between the people editing them.
- A few outside services help browsers find each other. They can see IP addresses.

## Where your board data goes
- **Your browser.** Boards and settings (theme, shortcuts) are saved in your browser's storage (IndexedDB and localStorage) so the app works offline. Clearing site data deletes them. Keep an export if it matters.
- **Other people on the board.** When someone opens the same board link, your browsers connect directly (WebRTC) and swap board content, your display name, cursor position and color. They can also see your IP address, as with any direct connection.
- **Anyone with the link.** The board ID in the link is the only key. Share it only with people you trust.
- **Comments.** Comments, replies and pictures in them are saved in the board, with the name and color you chose and the time. Everyone with the board link gets them. A picture is shrunk and saved again as a JPEG first, which removes its metadata (such as location). An @mention is plain text: it picks from the names of people on the board and past commenters, and sends no email or notification. Comments are not saved in version history or in exported board files.
- **Version history.** Boards keep earlier versions inside the board, shared with everyone who has the link. Content you delete from a board can stay in its version history until that version is pruned (the oldest autosaves go first) or its name is removed and it ages out.

## Live activities (join page)
A host can run polls, quizzes, Q&A and other activities from a board. People join on their own device with a join link (`/join/#...`). The join link is the key to that session only. It does not give access to the board.
- **Your name.** No account. You can type a name (up to 32 characters). Named activities send your name and a color with your answers. Anonymous activities send neither. Your browser also makes a random key for each session, not linked to you or the board. It lets the host count people and keep one answer per person, and it links your answers within that session.
- **Reactions** (emoji) are sent without your name or key.
- **Where answers go.** Answers travel directly between the devices in the session (WebRTC), through the same signaling and STUN servers as boards (with a different hashed room name). Every device in the session receives all answers, with names for named activities, even when results are hidden on screen. Devices in the session can see each other's IP addresses.
- **The host's board.** Results are saved on the activity card in the board. For some activities (open answers, Q&A, quiz leaderboards) that includes the answers and the names given. The host can also turn results into stickies on the board or download them as a CSV file. Everyone with the board link can see what is on the board, including in version history. Exported board files include the cards, their results and their pictures.
- **Pictures.** For pin-on-image activities, the host adds a picture. It is shrunk and saved again as a JPEG, which removes its metadata. It is saved in the board and sent to every device in the session. It is removed from the board about a day after no activity uses it.
- **On your device.** The join page saves the name you typed, your session key and a copy of the session in your browser (localStorage and IndexedDB). Copies of sessions older than 7 days are deleted the next time you open a join link. Clearing site data deletes them at once.

## Outside services we use
- **GitHub Pages** serves the site files. GitHub logs visitor IP addresses for security. See the [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
- **Signaling server** (`signal.lilboardz.com`, run by the Lil Boardz project on Cloudflare Workers) helps browsers on the same board find each other. It sees your IP address and a hashed room name, not the board link. The connection details it passes between browsers are encrypted with a key from the board link. It never receives board content. Our code does not log any of this; Cloudflare, as the host, handles the connection under the [Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/).
- **STUN servers** (Google and Twilio, the WebRTC library's defaults) tell your browser its public IP address so a direct connection can be made. They see your IP address.
- **GIPHY** powers GIF search, when the site is built with it (lilboardz.com is). When you open the GIFs tab, your browser asks GIPHY for trending GIFs. When you search there, or search on the All tab of the emoji and sticker picker, the first 50 characters of your search are sent to GIPHY. Requests go straight from your browser to GIPHY, without cookies or a referrer. GIPHY sees your IP address and your search. A GIF on a board is saved as its GIPHY id only; every browser that shows it loads it from GIPHY (`i.giphy.com`), which sees that browser's IP address.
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
