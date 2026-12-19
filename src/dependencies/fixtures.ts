import { parseDependenciesBoard, type DependenciesBoard } from "./schema.js";

/** A small made-up launch plan used across tests. */
export function sampleBoard(): DependenciesBoard {
  return parseDependenciesBoard({
    template: "dependencies",
    title: "Recipe app launch",
    groups: {
      owner: [
        { id: "you", label: "You" },
        { id: "agent", label: "Agents" },
      ],
      pr: [
        { id: "search", label: "Search PR" },
        { id: "store", label: "Store page PR" },
      ],
    },
    lanes: "owner",
    tasks: [
      { id: "pick-name", groups: { owner: "you" }, text: "Pick the app's name", status: "done", blocks: ["store-copy"] },
      { id: "index-recipes", groups: { owner: "agent", pr: "search" }, text: "Index the recipes", status: "doing", blocks: ["try-search"], tag: "Search PR" },
      { id: "try-search", groups: { owner: "you" }, text: "Try search on ten recipes", blocks: ["search-ui"], tag: "Decision" },
      { id: "search-ui", groups: { owner: "agent", pr: "search" }, text: "Build the search box", blocks: ["submit"], tag: "Search PR" },
      { id: "store-copy", groups: { owner: "agent", pr: "store" }, text: "Write the store page", blocks: ["screenshots", "submit"], tag: "Store page PR" },
      { id: "screenshots", groups: { owner: "agent", pr: "store" }, text: "Take the screenshots", blocks: ["submit"], data: { device: "phone" } },
      { id: "test-photos", groups: { owner: "you" }, text: "Test photo upload on a phone" },
      { id: "submit", groups: { owner: "you" }, text: "Submit for review" },
    ],
    notes: [
      { near: "try-search", text: "20 min" },
      { near: "index-recipes", text: "Halfway" },
    ],
  });
}
