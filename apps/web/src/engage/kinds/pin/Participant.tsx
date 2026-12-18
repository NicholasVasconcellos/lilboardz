/**
 * Pin on image, participant side (plan 11, 5.3): the picture from the engage doc, own pins, and
 * results (other pins, heatmap past 150, revealed areas with in/out text).
 * Must not import the app, the canvas, or the board-side pin files.
 */
import { PinDef, PinResponse, PinResults, cleanPins, inAnyArea } from "@open-board/schema/engage/pin";
import type { EngageMediaSource, KindJoinUI, ParticipantProps } from "../types";
import { usePicture } from "./joinMedia";
import { PinStage } from "./Stage";
import { useState } from "react";
import "./pin.css";

export const JOIN_COPY = {
  hint1: "Tap the picture to drop a pin.",
  hintN: (n: number) => `Tap the picture to drop up to ${n} pins.`,
  loading: "Loading the picture…",
  slow: "The picture has not arrived yet. Keep this page open.",
  bad: "This picture can't be shown. Ask the host to restart the activity.",
  inside: "Your pin is inside the correct area.",
  outside: "Your pin is outside the correct area.",
  some: (k: number, n: number) => `${k} of your ${n} pins are inside the correct area.`,
  people: (k: number, n: number) => `${k} of ${n} people pinned inside the correct area.`,
} as const;

/** Above this many other pins the results show a heatmap. */
export const HEAT_OVER = 150;

function Picture({ def, media, children }: { def: PinDef; media?: EngageMediaSource; children: (src: string, onBad: () => void) => React.ReactNode }) {
  const pic = usePicture(media, def.image);
  // Bytes that pass the checks can still fail to decode in this browser: show "can't be shown".
  const [failed, setFailed] = useState<string | null>(null);
  const broken = pic.state === "ready" && failed === pic.url;
  if (pic.state === "ready" && !broken) {
    const url = pic.url;
    return <>{children(url, () => setFailed(url))}</>;
  }
  const text = pic.state === "bad" || broken ? JOIN_COPY.bad : pic.state === "slow" ? JOIN_COPY.slow : JOIN_COPY.loading;
  return (
    <div className="ob-pin-wait" role="status" style={{ aspectRatio: def.image ? String(def.image.w / def.image.h) : "4 / 3" }}>
      {text}
    </div>
  );
}

const parseDefOr = (d: unknown) => {
  const r = PinDef.safeParse(d);
  return r.success ? r.data : null;
};

export function PinParticipant({ def: raw, value, onChange, disabled, media }: ParticipantProps<PinDef, PinResponse>) {
  const def = parseDefOr(raw);
  if (!def) return null;
  const pins = value ? cleanPins(value.pins, def.maxPins) : [];
  return (
    <div className="ob-col">
      <p className="ob-join-line">{def.maxPins === 1 ? JOIN_COPY.hint1 : JOIN_COPY.hintN(def.maxPins)}</p>
      <Picture def={def} media={media}>
        {(src, onBad) => (
          <PinStage
            src={src}
            onImgError={onBad}
            alt={def.image?.alt ?? ""}
            aspect={def.image ? def.image.w / def.image.h : 4 / 3}
            pins={pins}
            maxPins={def.maxPins}
            readOnly={disabled}
            onChange={(next) => onChange(next.length ? { pins: next } : null)}
            areas={def.correct}
          />
        )}
      </Picture>
    </div>
  );
}

/** In/out text for own pins once the area is revealed. */
export function inOutText(def: PinDef, mine: PinResponse | null): string | null {
  if (!def.correct.length || !mine?.pins.length) return null;
  const pins = cleanPins(mine.pins, def.maxPins);
  const k = pins.filter((p) => inAnyArea(p, def.correct)).length;
  if (pins.length === 1) return k ? JOIN_COPY.inside : JOIN_COPY.outside;
  return JOIN_COPY.some(k, pins.length);
}

export function PinParticipantResults({ def: raw, results, media, mine: mineRaw }: { def: PinDef; results: PinResults; media?: EngageMediaSource; mine?: unknown }) {
  const def = parseDefOr(raw);
  const parsed = PinResponse.safeParse(mineRaw);
  const mine = parsed.success ? parsed.data : null;
  const r = PinResults.safeParse(results);
  if (!def || !r.success) return null;
  const s = r.data;
  const own = mine ? cleanPins(mine.pins, def.maxPins) : [];
  const heat = s.pins > HEAT_OVER ? s.grid : null;
  const io = inOutText(def, mine ?? null);
  return (
    <div className="ob-col">
      <Picture def={def} media={media}>
        {(src, onBad) => (
          <PinStage src={src} onImgError={onBad} alt={def.image?.alt ?? ""} aspect={def.image ? def.image.w / def.image.h : 4 / 3} pins={own} maxPins={def.maxPins} readOnly others={s.points} heat={heat} areas={def.correct} />
        )}
      </Picture>
      <p className="ob-join-line">{s.respondents === 1 ? "1 person" : `${s.respondents} people`} · {s.pins === 1 ? "1 pin" : `${s.pins} pins`}</p>
      {io && <p className="ob-join-line ob-join-warn">{io}</p>}
      {s.correct && def.correct.length > 0 && <p className="ob-join-line">{JOIN_COPY.people(s.correct.respondents, s.respondents)}</p>}
    </div>
  );
}

export const pinJoin: KindJoinUI<PinDef, PinResponse, PinResults> = {
  kind: "pin",
  Participant: PinParticipant,
  ParticipantResults: PinParticipantResults,
};
