/**
 * Shape registry for Lil Boardz: every `geo` shape kind (built-ins and packs),
 * its geometry, label area and picker metadata. Pure TypeScript, no DOM.
 */
import "./builtins";

export * from "./path";
export * from "./registry";
export { naturalAspect, resetAspectBox } from "./aspect";
export { parseSvgPath, MAX_PATH_CHARS } from "./svgPath";
export { registerPack, unregisterPack, ShapePack, PackShape } from "./packs";
export { BASIC, FLOWCHART, BPMN } from "./builtins";
