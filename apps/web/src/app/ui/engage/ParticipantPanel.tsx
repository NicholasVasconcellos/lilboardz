/**
 * STUB (replaced by the join-page workstream): "Answer here" side panel (plan 01, 3.6).
 * Renders the join page's ActivityHost connected to the engage doc as a participant.
 * Default export so the app can lazy-load it.
 */
export interface ParticipantPanelProps {
  engageId: string;
  /** Prefill for the participant name (board user name). */
  userName: string;
  userColor: string;
  onClose(): void;
}

export default function ParticipantPanel(_props: ParticipantPanelProps) {
  return null;
}
