/**
 * Text commands: `#swimlane vertical, Design, Build, Ship` -> a Plan of shapes and links.
 * Import as "@open-board/schema/commands" (not re-exported from the main entry).
 */
export * from "./types";
export * from "./consts";
export { scan } from "./scan";
export { bind, coerce, describeType, enumValue, findParam, typeLabel, type Bound, type Coerced } from "./bind";
export { checkPlan, frameName, normalizePlan, planBounds, shapeSize, TEXT_H } from "./plan";
export { describeCommands, editDistance, getCommand, listCommands, nearest, usage, type CommandInfo, type CommandParamInfo } from "./registry";
export { planCommand, type CommandResult } from "./run";
export { applyCompletion, complete, type Completion, type CompletionItem } from "./complete";
