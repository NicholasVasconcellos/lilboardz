/**
 * Emoji, sticker and GIF picker.
 *
 * Reusable: the board toolbar shows all tabs; comments and the board title icon
 * can show just emoji with `tabs={["emojis"]}`. The picker only reports what was
 * picked (`onPick`); the caller decides what to do with it.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { MediaItem } from "../engine/editor";
import {
  loadCatalog, pushRecent, readRecent, readTone, searchEmoji, searchStickers, SKIN_SWATCHES, STICKERS, withSkin,
  writeTone, type Catalog, type EmojiRow, type RecentItem, type SkinTone,
} from "../emoji/catalog";
import { gifsEnabled, searchGifs, type GifHit } from "../emoji/giphy";
import { Icon } from "./icons";

export type PickerTab = "all" | "stickers" | "emojis" | "gifs";
const TAB_LABEL: Record<PickerTab, string> = { all: "All", stickers: "Stickers", emojis: "Emojis", gifs: "GIFs" };
const ALL_TABS: PickerTab[] = ["all", "stickers", "emojis", "gifs"];

export interface EmojiPickerProps {
  onPick: (item: MediaItem, opts: { keepOpen: boolean }) => void;
  onClose?: () => void;
  tabs?: PickerTab[];
  /** Accessible name of the dialog. */
  label?: string;
}

export function EmojiPicker({ onPick, onClose, tabs = ALL_TABS, label = "Emoji, stickers and GIFs" }: EmojiPickerProps) {
  const [tab, setTab] = useState<PickerTab>(tabs.includes("emojis") ? (tabs.length === 1 ? "emojis" : tabs[0]!) : tabs[0]!);
  const [query, setQuery] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [tone, setTone] = useState<SkinTone>(readTone);
  const [toneOpen, setToneOpen] = useState(false);
  const [recent, setRecent] = useState<RecentItem[]>(readRecent);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void loadCatalog().then((c) => live && setCatalog(c));
    searchRef.current?.focus();
    return () => {
      live = false;
    };
  }, []);

  const pick = useCallback((item: MediaItem, keepOpen: boolean) => {
    if (item.kind !== "gif") {
      pushRecent({ kind: item.kind, emoji: item.emoji });
      setRecent(readRecent());
    }
    onPick(item, { keepOpen });
  }, [onPick]);

  const chooseTone = (t: SkinTone) => {
    setTone(t);
    writeTone(t);
    setToneOpen(false);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (toneOpen) setToneOpen(false);
      else onClose?.();
      return;
    }
    // Arrow keys move between cells of the grid that has focus.
    const cell = (e.target as HTMLElement).closest?.(".ob-pick-cell") as HTMLElement | null;
    if (!cell || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const grid = cell.closest(".ob-pick-scroll");
    if (!grid) return;
    const cells = [...grid.querySelectorAll<HTMLElement>(".ob-pick-cell")];
    const i = cells.indexOf(cell);
    const cols = Math.max(1, Math.round(grid.clientWidth / Math.max(1, cell.offsetWidth)));
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key]!;
    const next = cells[Math.max(0, Math.min(cells.length - 1, i + step))];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  const showTabs = tabs.length > 1;
  return (
    <div className="ob-island ob-picker" role="dialog" aria-label={label} onKeyDown={onKeyDown}>
      <div className="ob-pick-search">
        <Icon name="search" size={18} />
        <input
          ref={searchRef}
          className="ob-input"
          type="search"
          placeholder="Search"
          aria-label="Search"
          value={query}
          maxLength={50}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              // Enter picks the first result.
              const first = e.currentTarget.closest(".ob-picker")?.querySelector<HTMLButtonElement>(".ob-pick-cell");
              first?.click();
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              e.currentTarget.closest(".ob-picker")?.querySelector<HTMLButtonElement>(".ob-pick-cell")?.focus();
            }
          }}
        />
      </div>
      {showTabs && (
        <div className="ob-pick-tabs" role="tablist" aria-label="Kind">
          {tabs.map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className="ob-pick-tab" onClick={() => setTab(t)}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
      )}
      {tab === "gifs" ? (
        <GifPanel query={query} onPick={pick} />
      ) : (
        <EmojiPanel
          tab={tab}
          query={query}
          catalog={catalog}
          tone={tone}
          toneOpen={toneOpen}
          setToneOpen={setToneOpen}
          chooseTone={chooseTone}
          recent={tab === "all" ? recent : recent.filter((r) => r.kind === "emoji")}
          showGifs={tab === "all" && tabs.includes("gifs")}
          onPick={pick}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
interface PanelProps {
  tab: PickerTab;
  query: string;
  catalog: Catalog | null;
  tone: SkinTone;
  toneOpen: boolean;
  setToneOpen: (v: boolean) => void;
  chooseTone: (t: SkinTone) => void;
  recent: RecentItem[];
  showGifs: boolean;
  onPick: (item: MediaItem, keepOpen: boolean) => void;
}

function EmojiPanel(p: PanelProps) {
  const { tab, query, catalog, tone } = p;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeGroup, setActiveGroup] = useState(0);
  const q = query.trim();
  const wantStickers = tab === "all" || tab === "stickers";
  const wantEmoji = tab === "all" || tab === "emojis";

  const byGroup = useMemo(() => {
    if (!catalog) return [];
    const g: EmojiRow[][] = catalog.groups.map(() => []);
    for (const r of catalog.emojis) g[r[3]]?.push(r);
    return g;
  }, [catalog]);
  const results = useMemo(() => (q && catalog && wantEmoji ? searchEmoji(catalog.emojis, q) : []), [q, catalog, wantEmoji]);
  const stickerHits = q ? searchStickers(q) : STICKERS;

  // Scroll spy: highlight the category in view.
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || q) return;
    const top = el.getBoundingClientRect().top + 8;
    let cur = 0;
    for (const h of el.querySelectorAll<HTMLElement>("[data-group]")) {
      if (h.getBoundingClientRect().top <= top) cur = Number(h.dataset.group);
    }
    setActiveGroup(cur);
  };
  const jump = (i: number) => {
    const el = scrollRef.current;
    const h = el?.querySelector<HTMLElement>(`[data-group="${i}"]`);
    if (el && h) el.scrollTop += h.getBoundingClientRect().top - el.getBoundingClientRect().top;
    setActiveGroup(i);
  };

  const cell = (emoji: string, name: string, kind: "emoji" | "sticker", key: string) => (
    <button
      key={key}
      className={`ob-pick-cell${kind === "sticker" ? " ob-pick-sticker" : ""}`}
      title={name}
      aria-label={kind === "sticker" ? `${name} sticker` : name}
      onClick={(e) => p.onPick({ kind, emoji }, e.shiftKey)}
    >
      <span aria-hidden="true">{emoji}</span>
    </button>
  );
  const emojiCell = (r: EmojiRow) => cell(withSkin(r, tone), r[1], "emoji", r[0]);

  const toneControl = wantEmoji && (
    <div className="ob-pick-tone">
      {p.toneOpen ? (
        <div role="radiogroup" aria-label="Skin tone" className="ob-pick-tones">
          {SKIN_SWATCHES.map((s, i) => (
            <button
              key={s}
              role="radio"
              aria-checked={tone === i}
              aria-label={["Default", "Light", "Medium-light", "Medium", "Medium-dark", "Dark"][i] + " skin tone"}
              className="ob-pick-cell ob-pick-tone-opt"
              onClick={() => p.chooseTone(i as SkinTone)}
            >
              <span aria-hidden="true">{s}</span>
            </button>
          ))}
        </div>
      ) : (
        <button className="ob-pick-tone-btn" aria-label="Skin tone" aria-expanded={false} onClick={() => p.setToneOpen(true)}>
          Skin tone <span aria-hidden="true">{SKIN_SWATCHES[tone]}</span>
        </button>
      )}
    </div>
  );

  return (
    <>
      {wantEmoji && !q && catalog && (
        <div className="ob-pick-cats" role="toolbar" aria-label="Categories">
          {catalog.groups.map((g, i) => (
            <button
              key={g.key}
              className="ob-btn ob-pick-cat"
              aria-pressed={activeGroup === i}
              aria-label={g.label}
              title={g.label}
              onClick={() => jump(i)}
            >
              <Icon name={`cat-${g.key}`} size={20} />
            </button>
          ))}
        </div>
      )}
      <div className="ob-pick-scroll" ref={scrollRef} onScroll={onScroll}>
        {q ? (
          <>
            {wantStickers && stickerHits.length > 0 && (
              <Section title="Stickers">
                {stickerHits.map((s) => cell(s.emoji, s.name.split(" ")[0]!, "sticker", s.emoji))}
              </Section>
            )}
            {wantEmoji && (
              <Section title="Emojis" right={toneControl}>
                {!catalog ? <Loading /> : results.length ? results.map(emojiCell) : null}
              </Section>
            )}
            {p.showGifs && gifsEnabled() && <GifStrip query={q} onPick={p.onPick} />}
            {(!wantEmoji || (catalog && !results.length)) && (!wantStickers || !stickerHits.length) && (
              <p className="ob-pick-empty">No matches for “{q}”.</p>
            )}
          </>
        ) : (
          <>
            {p.recent.length > 0 && tab !== "stickers" && (
              <Section title="Recent">
                {p.recent.map((r) => cell(r.emoji, r.kind === "sticker" ? "Recent sticker" : "Recent emoji", r.kind, `${r.kind}:${r.emoji}`))}
              </Section>
            )}
            {wantStickers && (
              <Section title="Stickers">
                {STICKERS.map((s) => cell(s.emoji, s.name.split(" ")[0]!, "sticker", s.emoji))}
              </Section>
            )}
            {wantEmoji && !catalog && <Loading />}
            {wantEmoji && catalog && catalog.groups.map((g, i) => (
              <Section key={g.key} title={g.label} group={i} right={i === 0 ? toneControl : undefined}>
                {byGroup[i]!.map(emojiCell)}
              </Section>
            ))}
          </>
        )}
      </div>
    </>
  );
}

function Section({ title, group, right, children }: { title: string; group?: number; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="ob-pick-section" aria-label={title} data-group={group}>
      <div className="ob-pick-head">
        <h3>{title}</h3>
        {right}
      </div>
      <div className="ob-pick-grid">{children}</div>
    </section>
  );
}

const Loading = () => <p className="ob-pick-empty">Loading…</p>;

// ---------------------------------------------------------------------------
function useGifSearch(query: string, enabled: boolean) {
  const [state, setState] = useState<{ hits: GifHit[]; loading: boolean; error: boolean }>({ hits: [], loading: enabled, error: false });
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    setState((s) => ({ ...s, loading: true, error: false }));
    const t = setTimeout(() => {
      searchGifs(query, ac.signal)
        .then((hits) => setState({ hits, loading: false, error: false }))
        .catch((e: unknown) => {
          if ((e as Error)?.name !== "AbortError") setState({ hits: [], loading: false, error: true });
        });
    }, 300);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [query, enabled]);
  return state;
}

function GifCell({ g, onPick }: { g: GifHit; onPick: PanelProps["onPick"] }) {
  return (
    <button
      className="ob-pick-gif"
      title={g.title || "GIF"}
      aria-label={g.title || "GIF"}
      style={{ aspectRatio: `${g.w} / ${g.h}` }}
      onClick={(e) => onPick({ kind: "gif", id: g.id, title: g.title, w: g.w, h: g.h }, e.shiftKey)}
    >
      <img src={g.preview} alt="" loading="lazy" referrerPolicy="no-referrer" />
    </button>
  );
}

function GifPanel({ query, onPick }: { query: string; onPick: PanelProps["onPick"] }) {
  const enabled = gifsEnabled();
  const { hits, loading, error } = useGifSearch(query, enabled);
  if (!enabled) {
    return (
      <div className="ob-pick-scroll">
        <p className="ob-pick-empty">
          GIF search is off on this site. It needs a free GIPHY API key set as <code>VITE_GIPHY_API_KEY</code> when the site is built.
        </p>
      </div>
    );
  }
  const cols: GifHit[][] = [[], []];
  const heights = [0, 0];
  for (const g of hits) {
    const c = heights[0]! <= heights[1]! ? 0 : 1;
    cols[c]!.push(g);
    heights[c]! += g.h / g.w;
  }
  return (
    <>
      <div className="ob-pick-scroll">
        {error && <p className="ob-pick-empty">Couldn't reach GIPHY. Try again.</p>}
        {!error && !loading && !hits.length && <p className="ob-pick-empty">No GIFs found.</p>}
        <div className="ob-pick-gifs">
          {cols.map((col, i) => (
            <div key={i} className="ob-pick-gifcol">
              {col.map((g) => <GifCell key={g.id} g={g} onPick={onPick} />)}
            </div>
          ))}
        </div>
      </div>
      <div className="ob-pick-attrib">Powered by GIPHY</div>
    </>
  );
}

/** A few GIF results inside the All tab's search. */
function GifStrip({ query, onPick }: { query: string; onPick: PanelProps["onPick"] }) {
  const { hits } = useGifSearch(query, true);
  if (!hits.length) return null;
  return (
    <Section title="GIFs" right={<span className="ob-pick-attrib-inline">Powered by GIPHY</span>}>
      {hits.slice(0, 6).map((g) => <GifCell key={g.id} g={g} onPick={onPick} />)}
    </Section>
  );
}
