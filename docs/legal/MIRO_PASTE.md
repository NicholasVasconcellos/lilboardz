# Miro paste: legal notes (internal)

The "copy to Miro" feature writes data to the clipboard in a format Miro reads. Miro does not document or license this format.

## Rules
1. **Learn the format only from our own clipboard.** Copy objects we made on our own boards and read what lands on the clipboard. Do not read, decompile or copy Miro's JavaScript, and do not call Miro's private APIs. Miro's terms ban reverse engineering and access to non-public APIs, so the person studying the format must not do it in ways the terms forbid.
2. **Write our own code.** No code, schemas or text copied from Miro. Keep short notes (`docs/miro-format-notes.md`) of what was observed and when, as a clean-room record.
3. **One-way, user-triggered.** Only write the clipboard when the user presses Copy. Never send data to Miro's servers.
4. **Behind a feature flag**, default on, labeled "experimental", so it can be turned off fast if Miro objects or changes the format.
5. **Plain fallback.** Always also write standard formats (text/plain, text/html, image/svg+xml) so paste still works if Miro's format breaks.
6. **Name use.** Say "paste into Miro" in plain text only. No Miro logo or UI copies. See TRADEMARKS.md.
7. **If Miro sends a complaint**, turn the flag off and talk to a lawyer before replying.

## Why this is likely OK (not legal advice)
- File and data formats are generally not protected by copyright; interoperability is a recognized defense (EU Software Directive art. 6, US DMCA 1201(f), Sega v. Accolade).
- Others ship the same thing (monday.com WorkCanvas pastes from Miro).
- The main risk is contract (Miro's terms), not copyright. It falls on whoever studied the format, so rule 1 matters.
