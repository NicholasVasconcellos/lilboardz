/**
 * Room options for y-webrtc. The implementation lives in @open-board/schema so
 * the MCP server derives the exact same rooms; see packages/schema/src/room.ts.
 */
export {
  BOARD_ID_RE, isValidBoardId, readBoardIdFromHash, newBoardId, roomOptions, type RoomOptions,
} from "@open-board/schema/room";
export {
  engageRoomOptions, readEngageIdFromHash, createEngageId, type EngageRoomOptions,
  ENGAGE_HOST_MAX_CONNS, ENGAGE_PARTICIPANT_MAX_CONNS,
} from "@open-board/schema/room";
