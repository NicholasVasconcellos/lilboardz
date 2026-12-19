import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { MAX_BOARD_MEDIA_BYTES, PinDef, refFor, type PinImageRef } from "@open-board/schema/engage";
import { fakePng } from "@open-board/schema/engage/testing";
import { byText, click, flush, render } from "../../../test/render";
import { attachPinMedia } from "./boardImages";
import { EDITOR_COPY, PinEditor } from "./Editor";
import type { KindEditorCtx } from "../types";

vi.mock("./image", async (orig) => ({
  ...(await orig<typeof import("./image")>()),
  decodeUpload: vi.fn(async () => ({ ok: true, src: { width: 400, height: 300 } })),
  storePicture: vi.fn(),
}));
import { MSG, storePicture } from "./image";

const PNG = fakePng(400, 300, 2000);
const REF = { ...(refFor(PNG) as object), alt: "" } as PinImageRef;
const base = PinDef.parse({ kind: "pin", title: "Q" });

let off = () => {};
afterEach(() => off());

function mount(def: PinDef, ctx?: Partial<KindEditorCtx>, cardDef?: () => unknown) {
  const doc = new Y.Doc();
  const editor = cardDef ? ({ store: { getShape: (id: string) => (id === "shape:card01" ? { type: "activity", props: { def: cardDef() } } : undefined) } } as never) : undefined;
  off = attachPinMedia({ doc, render: () => {}, editor });
  const onChange = vi.fn();
  const full: KindEditorCtx | undefined = ctx ? { cardId: "shape:card01", state: "draft", respondents: 0, reset: vi.fn(), confirm: vi.fn(), ...ctx } : undefined;
  const r = render(<PinEditor def={def} onChange={onChange} ctx={full} />);
  return { ...r, onChange, ctx: full, doc };
}

async function upload(host: HTMLElement) {
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["x"], "Floor plan.png", { type: "image/png" })], configurable: true });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await flush();
  await flush();
}

describe("pin editor", () => {
  it("stepper clamps 1..10; Add area stops at 4", () => {
    const m = mount(base);
    expect(m.host.querySelector('[aria-label="Fewer pins"]')!.hasAttribute("disabled")).toBe(true);
    click(m.host.querySelector('[aria-label="More pins"]'));
    expect(m.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxPins: 2 }));
    m.unmount();
    const ten = mount({ ...base, maxPins: 10 });
    expect(ten.host.querySelector('[aria-label="More pins"]')!.hasAttribute("disabled")).toBe(true);
    ten.unmount();
    const a = { shape: "rect" as const, x: 0, y: 0, w: 0.1, h: 0.1 };
    const four = mount({ ...base, image: REF, correct: [a, a, a, a] });
    expect(byText(four.host, "Add area")!.hasAttribute("disabled")).toBe(true);
    four.unmount();
  });
  it("upload sets the picture with the file name as description", async () => {
    vi.mocked(storePicture).mockResolvedValueOnce(REF);
    const m = mount(base);
    await upload(m.host);
    expect(m.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ image: { ...REF, alt: "Floor plan" }, source: { type: "upload" } }));
    m.unmount();
  });
  it("a finished upload keeps edits made to the card while it ran", async () => {
    let resolve: (r: PinImageRef) => void = () => {};
    vi.mocked(storePicture).mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    let card: PinDef = base;
    const m = mount(base, {}, () => card);
    await upload(m.host);
    card = { ...base, maxPins: 5, title: "Edited meanwhile" };
    resolve(REF);
    await flush();
    await flush();
    expect(m.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ maxPins: 5, title: "Edited meanwhile", image: { ...REF, alt: "Floor plan" } }));
    m.unmount();
  });
  it("an unexpected upload failure says upload, not capture", async () => {
    vi.mocked(storePicture).mockRejectedValueOnce(new Error("boom"));
    const m = mount(base);
    await upload(m.host);
    expect(m.host.querySelector('[role="alert"]')!.textContent).toBe(MSG.upload);
    expect(m.onChange).not.toHaveBeenCalled();
    m.unmount();
  });
  it("the board budget error shows", async () => {
    vi.mocked(storePicture).mockResolvedValueOnce("This board has too many pictures in pin activities. Delete an old pin activity; its picture is removed a day later, which frees up space.");
    const m = mount(base);
    await upload(m.host);
    expect(m.host.querySelector('[role="alert"]')!.textContent).toMatch(/too many pictures/);
    expect(m.onChange).not.toHaveBeenCalled();
    expect(MAX_BOARD_MEDIA_BYTES).toBe(2_000_000);
    m.unmount();
  });
  it("changing the picture with answers asks first; confirming resets", async () => {
    vi.mocked(storePicture).mockResolvedValueOnce(REF);
    const m = mount({ ...base, image: REF }, { state: "closed", respondents: 3 });
    await upload(m.host);
    expect(m.ctx!.confirm).toHaveBeenCalledWith(EDITOR_COPY.changeClears, "Clear pins", expect.any(Function));
    expect(m.onChange).not.toHaveBeenCalled();
    const run = vi.mocked(m.ctx!.confirm).mock.calls[0]![2];
    run();
    await flush();
    await flush();
    expect(m.ctx!.reset).toHaveBeenCalled();
    expect(m.onChange).toHaveBeenCalled();
    m.unmount();
  });
  it("display switch and reveal checkbox", () => {
    const m = mount({ ...base, image: REF, correct: [{ shape: "rect", x: 0, y: 0, w: 0.2, h: 0.2 }] }, { state: "open" });
    click(byText(m.host, "Heatmap"));
    expect(m.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ display: "heatmap" }));
    expect(m.host.textContent).toContain("(participants will see it)");
    click(m.host.querySelector('input[type="checkbox"]'));
    expect(m.onChange).toHaveBeenLastCalledWith(expect.objectContaining({ revealCorrect: true }));
    // Picture buttons are locked while open.
    expect(byText(m.host, EDITOR_COPY.upload)!.hasAttribute("disabled")).toBe(true);
    m.unmount();
  });
});
