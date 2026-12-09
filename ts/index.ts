/** repo-map: the module map and the map facts of a repository. */
export { MAP_DIRECTORY, mapPath, mapPathOrNull } from "./map-facts/fact.ts";
export { mapWrite, mapRetire, mapMove, type MapWrite } from "./map-facts/write.ts";
export { readMap, type MapFact, type MapFile, type MapReadOptions } from "./map-facts/read.ts";
export { mapListing, mapFacts, mapFactsOf, staleFacts, staleReason, type StaleFact } from "./map-facts/render.ts";
export { readModuleMap } from "./module-map/index.ts";
export { repoStoreName, headCommit } from "./git.ts";
