/**
 * Room options for y-webrtc. Use these instead of passing the board id directly.
 *
 * Why: the room name is sent in clear to public signaling servers. If it were the
 * board id, the server operator (or anyone reading its logs) could join the board.
 * So we send only a one-way hash as the room name, and use the board id (which
 * never leaves the URL #fragment) as the y-webrtc password. y-webrtc then derives
 * an AES-GCM key from it and encrypts all signaling, so only people with the link
 * can find and talk to peers.
 *
 * Usage:
 *   const boardId = readBoardIdFromHash(location.hash) ?? newBoardHash();
 *   const { roomName, password, signaling } = await roomOptions(boardId);
 *   new WebrtcProvider(roomName, doc, { password, signaling });
 */
import { createBoardId } from "@open-board/schema";
import { parseSignalingUrls } from "./signaling";

/** createBoardId() makes 22 chars from [A-Za-z0-9]. Reject anything else. */
export const BOARD_ID_RE = /^[A-Za-z0-9]{22}$/;

export function isValidBoardId(id: unknown): id is string {
  return typeof id === "string" && BOARD_ID_RE.test(id);
}

/** Reads "#<boardId>" from location.hash. Returns null when missing or malformed. */
export function readBoardIdFromHash(hash: string): string | null {
  const id = hash.replace(/^#/, "");
  return isValidBoardId(id) ? id : null;
}

export function newBoardId(): string {
  return createBoardId();
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface RoomOptions {
  roomName: string;
  password: string;
  signaling: string[];
}

export async function roomOptions(boardId: string, signalingEnv?: string): Promise<RoomOptions> {
  if (!isValidBoardId(boardId)) throw new Error("Invalid board id");
  return {
    roomName: "ob1-" + (await sha256Hex("open-board:room:v1:" + boardId)),
    password: boardId,
    signaling: parseSignalingUrls(signalingEnv),
  };
}
