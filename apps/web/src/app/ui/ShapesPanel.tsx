import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { aiPackPrompt, svgDataUrl, tintSvg, type PackShape } from "@open-board/schema";
import type { Editor } from "../engine/editor";
import { APP_NAME, REPO_URL } from "../../config";
import { library, type PackInfo, type SearchHit } from "../../packs/library";
import { filesFromInput, packFromJsonText, packFromPicked } from "../../packs/importer";
import { Icon } from "./icons";

/** MIME type for dragging a shape from the panel onto the board. */
export const SHAPE_DRAG_TYPE = "application/x-board-shape";
/** The shape being dragged (the drag payload only marks the type). */
export let draggingShape: { pack: string; shape: PackShape } | null = null;

const PAGE = 240;
const INK = "#1d1f23";
const DOCS_URL = `${REPO_URL}/blob/main/docs/shape-packs.md`;

/** Where to get vendor icon sets that we can't bundle (license), for import. */
const VENDOR_LINKS: Array<{ name: string; url: string }> = [
  { name: "AWS", url: "https://aws.amazon.com/architecture/icons/" },
  { name: "Azure", url: "https://learn.microsoft.com/azure/architecture/icons/" },
  { name: "Google Cloud", url: "https://cloud.google.com/icons" },
];

function usePacks() {
  return useSyncExternalStore(
    (l) => library.subscribe(l),
    () => library.packs,
  );
}

export function ShapesPanel({ editor, open, onClose }: { editor: Editor; open: boolean; onClose: () => void }) {
  const packs = usePacks();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (open) void library.load();
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!q) { setHits(null); return; }
    let live = true;
    setSearching(true);
    const t = setTimeout(() => {
      void library.search(q).then((h) => { if (live) { setHits(h); setSearching(false); } });
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [query, packs]);

  if (!open) return null;
  const place = (pack: string, shape: PackShape) => {
    editor.insertIcon(shape, pack);
    editor.container.querySelector<HTMLElement>("canvas[tabindex]")?.focus();
  };

  return (
    <aside className="ob-island ob-shapes" aria-label="Shapes">
      <div className="ob-shapes-head">
        <h2>Shapes</h2>
        <button className="ob-btn ob-btn-sm" aria-label="Add your own shapes" title="Add your own shapes" aria-pressed={adding} onClick={() => setAdding((a) => !a)}>
          <Icon name="plus" />
        </button>
        <button className="ob-btn ob-btn-sm" aria-label="Close shapes" title="Close · S" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <input
        className="ob-input ob-shapes-search"
        type="search"
        placeholder="Search shapes and icons"
        aria-label="Search shapes"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="ob-shapes-body">
        {adding && <AddShapes editor={editor} onDone={() => setAdding(false)} />}
        {library.error && <p className="ob-pop-help">{library.error}</p>}
        {hits ? (
          <section>
            <p className="ob-shapes-count">{searching ? "Searching…" : hits.length ? `${hits.length}${hits.length >= 120 ? "+" : ""} results` : "No shapes found"}</p>
            <Grid items={hits.map((h) => ({ pack: h.pack.id, shape: h.shape, hint: h.pack.name }))} onPick={place} />
          </section>
        ) : (
          packs.map((p) => <PackSection key={p.id} pack={p} onPick={place} />)
        )}
      </div>
    </aside>
  );
}

function PackSection({ pack, onPick }: { pack: PackInfo; onPick: (pack: string, s: PackShape) => void }) {
  const [collapsed, setCollapsed] = useState(false);
  const [all, setAll] = useState<PackShape[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [loading, setLoading] = useState(false);
  const shapes = all ?? pack.preview;
  const more = pack.count - shapes.length;

  const expand = async () => {
    setLoading(true);
    try {
      setAll((await library.shapes(pack.id)).shapes);
    } finally {
      setLoading(false);
    }
  };

  const licenseTitle = `License: ${pack.license}${pack.attribution ? `\n${pack.attribution}` : ""}`;
  return (
    <section className="ob-pack">
      <div className="ob-pack-head">
        <button className="ob-pack-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
          <span className="ob-pack-name">{pack.name}</span>
          <span className="ob-pack-chev" aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
        </button>
        <span className="ob-pack-license" title={licenseTitle}>{pack.user ? "Yours" : pack.license}</span>
        {pack.user && (
          <button className="ob-btn ob-btn-sm" aria-label={`Remove ${pack.name}`} title="Remove pack" onClick={() => void library.removeUserPack(pack.id)}>
            <Icon name="trash" />
          </button>
        )}
      </div>
      {!collapsed && (
        <>
          <Grid items={shapes.slice(0, shown).map((s) => ({ pack: pack.id, shape: s }))} onPick={onPick} />
          {all === null && more > 0 && (
            <button className="ob-shapes-more" onClick={() => void expand()} disabled={loading}>
              {loading ? "Loading…" : `+${more.toLocaleString()} shapes`}
            </button>
          )}
          {all !== null && shown < all.length && (
            <button className="ob-shapes-more" onClick={() => setShown((n) => n + PAGE)}>
              Show more ({(all.length - shown).toLocaleString()} left)
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Grid({ items, onPick }: { items: Array<{ pack: string; shape: PackShape; hint?: string }>; onPick: (pack: string, s: PackShape) => void }) {
  return (
    <div className="ob-shape-grid">
      {items.map(({ pack, shape, hint }) => (
        <button
          key={`${pack}/${shape.id}`}
          className="ob-shape-cell"
          title={hint ? `${shape.name} · ${hint}` : shape.name}
          aria-label={shape.name}
          draggable
          onDragStart={(e) => {
            draggingShape = { pack, shape };
            e.dataTransfer.setData(SHAPE_DRAG_TYPE, `${pack}/${shape.id}`);
            e.dataTransfer.effectAllowed = "copy";
          }}
          onDragEnd={() => { draggingShape = null; }}
          onClick={() => onPick(pack, shape)}
        >
          <ShapeThumb shape={shape} />
        </button>
      ))}
    </div>
  );
}

function ShapeThumb({ shape }: { shape: PackShape }) {
  const src = useMemo(() => svgDataUrl(tintSvg(shape.svg, INK)), [shape.svg]);
  return <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />;
}

/** Import files / a folder / a zip, paste pack JSON, or copy the AI prompt. */
function AddShapes({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const filesRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const prompt = useMemo(() => aiPackPrompt(APP_NAME), []);

  useEffect(() => {
    // React doesn't know webkitdirectory; set it on the element.
    folderRef.current?.setAttribute("webkitdirectory", "");
  }, []);

  const run = async (fn: () => Promise<{ pack: { name: string; shapes: unknown[] }; skipped: unknown[] }>) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      editor.toast(`Added "${r.pack.name}" with ${r.pack.shapes.length} shapes${r.skipped.length ? ` (${r.skipped.length} skipped)` : ""}.`);
      setJson("");
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't import that.");
    } finally {
      setBusy(false);
    }
  };
  const importFiles = (list: FileList | null) => {
    if (!list?.length) return;
    void run(async () => {
      const r = await packFromPicked(filesFromInput(list));
      await library.addUserPack(r.pack);
      return r;
    });
  };

  return (
    <div className="ob-add-shapes">
      <p className="ob-pop-help">
        Add a shape pack, a folder or zip of SVGs, or single SVG files. You can also drop them on the board. Packs stay in this browser.
      </p>
      <div className="ob-add-row">
        <button className="ob-pill" disabled={busy} onClick={() => filesRef.current?.click()}>Files or zip</button>
        <button className="ob-pill" disabled={busy} onClick={() => folderRef.current?.click()}>Folder</button>
      </div>
      <label className="ob-pop-label" htmlFor="ob-pack-json">Paste a pack (JSON)</label>
      <textarea
        id="ob-pack-json"
        className="ob-input ob-pack-json"
        rows={3}
        placeholder='{ "id": "my-pack", "name": "My pack", "shapes": [ … ] }'
        value={json}
        onChange={(e) => setJson(e.target.value)}
      />
      <div className="ob-add-row">
        <button
          className="ob-pill ob-pill-primary"
          disabled={busy || !json.trim()}
          onClick={() => void run(async () => {
            const r = packFromJsonText(json);
            await library.addUserPack(r.pack);
            return r;
          })}
        >
          Add pack
        </button>
        <button
          className="ob-pill"
          onClick={() => {
            void navigator.clipboard?.writeText(prompt).then(
              () => setMsg("AI prompt copied. Paste it in any AI chat, then paste its answer above."),
              () => setMsg("Couldn't copy. Select the prompt below and copy it."),
            );
          }}
        >
          Copy AI prompt
        </button>
      </div>
      {msg && <p className="ob-pop-help" role="status">{msg}</p>}
      <details>
        <summary className="ob-pop-label">Make a pack with AI</summary>
        <textarea className="ob-input ob-pack-json" readOnly rows={6} value={prompt} aria-label="AI prompt for a shape pack" />
      </details>
      <p className="ob-pop-help">
        Cloud icons: download the official set ({VENDOR_LINKS.map((v, i) => (
          <span key={v.name}>{i ? ", " : ""}<a href={v.url} target="_blank" rel="noopener noreferrer">{v.name}</a></span>
        ))}) and import the zip here. Their licenses don't let us ship them. <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">Pack format</a>
      </p>
      <input ref={filesRef} type="file" hidden multiple accept=".svg,.json,.zip,image/svg+xml,application/json,application/zip" onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} />
      <input ref={folderRef} type="file" hidden multiple onChange={(e) => { importFiles(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
