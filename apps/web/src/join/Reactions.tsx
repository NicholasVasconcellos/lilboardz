/**
 * Reactions bar on the join page (plan 01, 3.7): the six REACTION_EMOJIS as 44 px buttons.
 * Labels are a join-local copy so the join graph never imports src/app.
 */
import { REACTION_EMOJIS, type ReactionEmoji } from "@open-board/schema/engage";

export const REACTION_LABELS: Record<ReactionEmoji, string> = {
  "👍": "Thumbs up",
  "❤️": "Heart",
  "🔥": "Fire",
  "🤯": "Mind blown",
  "🎉": "Celebrate",
  "👋": "Wave",
};

export function Reactions({ onReact }: { onReact(emoji: ReactionEmoji): void }) {
  return (
    <div className="ob-join-reactions" role="group" aria-label="Send a reaction">
      {REACTION_EMOJIS.map((e) => (
        <button key={e} type="button" className="ob-join-reaction" aria-label={REACTION_LABELS[e]} onClick={() => onReact(e)}>
          <span aria-hidden="true">{e}</span>
        </button>
      ))}
    </div>
  );
}
