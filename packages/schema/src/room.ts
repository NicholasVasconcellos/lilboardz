/**
 * Room options for y-webrtc, shared by the web app and the MCP server.
 * Use these instead of passing the board id directly.
 *
 * Why: the room name is sent in clear to signaling servers. If it were the
 * board id, the server operator (or anyone reading its logs) could join the board.
 * So we send only a one-way hash as the room name, and use the board id (which
 * never leaves the URL #fragment) as the y-webrtc password. y-webrtc then derives
 * an AES-GCM key from it and encrypts all signaling, so only people with the link
 * can find and talk to peers.
 *
 * Usage:
 *   const { roomName, password, signaling } = await roomOptions(boardId);
 *   new WebrtcProvider(roomName, doc, { password, signaling });
 *
 * Changing the derivation splits every board between old and new clients.
 */
import { randomId } from "./ids";

/**
 * Default signaling server: the project's own (apps/signaling, a Cloudflare Worker). It only
 * accepts pages from lilboardz.com and localhost; self-hosters deploy their own copy and pass
 * its URL (VITE_SIGNALING_URLS in the app, OPENBOARD_SIGNALING for the MCP server).
 */
export const DEFAULT_SIGNALING: string[] = ["wss://signal.lilboardz.com"];
/** Signaling servers the app uses by default. */
export const SIGNALING: string[] = DEFAULT_SIGNALING;

/** Parse "wss://a,wss://b". Only wss:// URLs pass; anything else falls back to the defaults. */
export function parseSignalingUrls(raw: string | undefined): string[] {
  if (!raw) return DEFAULT_SIGNALING;
  const urls = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^wss:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(s));
  return urls.length ? urls : DEFAULT_SIGNALING;
}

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

/** Board ids are long and random so links can't be guessed (legal/security requirement). */
export const createBoardId = () => randomId(22);
export const newBoardId = (): string => createBoardId();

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

// ---------------------------------------------------------------------------
// Engage (audience) rooms. Own prefixes, so an engage id and a board id never
// share a room or a key purpose. The audience only ever gets the engage id.
// ---------------------------------------------------------------------------

/** Host tabs contact every newcomer directly (star plus thin mesh); see plan 01, 9.2. */
export const ENGAGE_HOST_MAX_CONNS = 64;
/** Participants: callers add a random 0..3. */
export const ENGAGE_PARTICIPANT_MAX_CONNS = 8;
export const ENGAGE_AGENT_MAX_CONNS = 10;

export interface EngageRoomOptions extends RoomOptions {
  maxConns: { host: number; participant: number; agent: number };
}

/**
 * Usage:
 *   const { roomName, password, signaling, maxConns } = await engageRoomOptions(engageId);
 *   new WebrtcProvider(roomName, doc, { password, signaling, maxConns: maxConns.host });
 */
export async function engageRoomOptions(engageId: string, signalingEnv?: string): Promise<EngageRoomOptions> {
  if (!isValidBoardId(engageId)) throw new Error("Invalid engage id");
  return {
    roomName: "obe1-" + (await sha256Hex("open-board:engage:v1:" + engageId)),
    password: engageId,
    signaling: parseSignalingUrls(signalingEnv),
    maxConns: { host: ENGAGE_HOST_MAX_CONNS, participant: ENGAGE_PARTICIPANT_MAX_CONNS, agent: ENGAGE_AGENT_MAX_CONNS },
  };
}

/** Engage ids have the board id format. */
export const readEngageIdFromHash = readBoardIdFromHash;
export const createEngageId = (): string => createBoardId();
