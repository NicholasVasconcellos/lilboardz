/**
 * Builds the static /shortcuts/ page from the keymap registry.
 * Regenerate with `npm run gen:shortcuts -w @open-board/web`; pages.test.ts fails when it is stale.
 * Relative import: this page must never pull the schema index (zod) or the canvas bundle.
 */
import { APP_NAME, REPO_URL } from "../config";
import { KEY_GROUPS, KEYMAP, chordsOf, formatChord, formatGesture, type KeyBinding } from "../../../../packages/schema/src/keymap";

const GH = REPO_URL;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function keysCell(b: KeyBinding, p: "mac" | "other"): string {
  return chordsOf(b, p).map((c) => `<kbd>${esc(formatChord(c, p))}</kbd>`).join(" or ");
}

function row(b: KeyBinding): string {
  const label = esc(b.label) + (b.when ? ` <span class="when">(${esc(b.when)})</span>` : "");
  if (b.gesture) {
    const mac = formatGesture(b, "mac");
    const other = formatGesture(b, "other");
    const cells = mac === other
      ? `<td colspan="2">${esc(mac)}</td>`
      : `<td>${esc(mac)}</td><td>${esc(other)}</td>`;
    return `            <tr><th scope="row">${label}</th>${cells}</tr>`;
  }
  return `            <tr><th scope="row">${label}</th><td>${keysCell(b, "mac")}</td><td>${keysCell(b, "other")}</td></tr>`;
}

export function renderShortcutsPage(): string {
  const listed = (KEYMAP as readonly KeyBinding[]).filter((b) => b.listed !== false);
  const sections = KEY_GROUPS.map((g) => {
    const rows = listed.filter((b) => b.group === g);
    if (!rows.length) return "";
    const id = g.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
    return `        <section aria-labelledby="g-${id}">
          <h2 id="g-${id}">${esc(g)}</h2>
          <div class="table-wrap">
          <table>
            <thead><tr><th scope="col">Action</th><th scope="col">Mac</th><th scope="col">Windows &amp; Linux</th></tr></thead>
            <tbody>
${rows.map(row).join("\n")}
            </tbody>
          </table>
          </div>
        </section>`;
  }).filter(Boolean).join("\n");

  const title = `${APP_NAME} keyboard shortcuts`;
  const desc = `Every keyboard shortcut and mouse, trackpad and touch gesture in ${APP_NAME}, for Mac and Windows.`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <meta name="description" content="${desc}" />
  <link rel="canonical" href="https://lilboardz.com/shortcuts/" />
  <link rel="icon" href="../favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/src/site/site.css" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${APP_NAME}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${desc}" />
  <meta property="og:url" content="https://lilboardz.com/shortcuts/" />
  <meta property="og:image" content="https://lilboardz.com/og-image.png" />
  <meta name="twitter:card" content="summary_large_image" />
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header">
    <div class="wrap">
      <a class="brand" href="../"><img src="../favicon.svg" alt="" width="28" height="28" />${APP_NAME}</a>
      <nav class="site-nav" aria-label="Main">
        <ul>
          <li><a href="../#features">Features</a></li>
          <li><a href="../self-hosted-whiteboard/">Self-host</a></li>
          <li><a href="../faq/">FAQ</a></li>
          <li><a href="${GH}">GitHub</a></li>
          <li><a href="../app/">Start a board</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main id="main">
    <section class="shortcuts" aria-labelledby="page-title">
      <div class="wrap prose">
        <h1 id="page-title">Keyboard shortcuts</h1>
        <p class="lead">Every key and gesture in ${APP_NAME}. In the app, press <kbd>?</kbd> to open this list next to your board.</p>
${sections}
      </div>
    </section>
  </main>
  <footer class="site-footer">
    <div class="wrap">
      <p><strong>${APP_NAME}.</strong> Free, open-source whiteboard.</p>
      <nav class="footer-nav" aria-label="Footer">
        <ul>
          <li><a href="${GH}">GitHub</a></li>
          <li><a href="${GH}#readme">Docs</a></li>
          <li><a href="../self-hosted-whiteboard/">Self-host</a></li>
          <li><a href="../shortcuts/">Shortcuts</a></li>
          <li><a href="${GH}/blob/main/LICENSE">License (MIT)</a></li>
          <li><a href="${GH}/blob/main/docs/legal/PRIVACY.md">Privacy</a></li>
          <li><a href="${GH}/blob/main/docs/legal/TERMS.md">Terms</a></li>
          <li><a href="../THIRD_PARTY_NOTICES.txt">Third-party notices</a></li>
        </ul>
      </nav>
    </div>
  </footer>
</body>
</html>
`;
}
