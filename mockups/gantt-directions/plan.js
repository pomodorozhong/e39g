// The sample plan every direction draws: a board file for a would-be `gantt` template.
// It copies the shape of a real working-order table (who does what, rough estimates, what blocks what,
// runs that go on their own overnight, "any time" filler, a hidden blocker), with made-up words.
// It is a classic script, not a module, so the pages open straight from disk.
window.PLAN = {
  $schema: "https://raw.githubusercontent.com/pomodorozhong/e39g/main/schema/gantt.json",
  template: "gantt",
  title: "Pick the default subtitle model",
  // Times are local. "now" is when the plan was drafted; nothing unfinished is placed before it.
  now: "2026-12-18T19:00",
  // When each kind of worker can work. Tasks are placed into these windows.
  calendar: {
    you: { weekdays: [["19:00", "22:00"]], weekends: [["10:00", "12:30"], ["14:00", "18:00"]] },
    agent: { every: [["08:00", "24:00"]] },
    run: { every: [["00:00", "24:00"]] },
  },
  groups: {
    owner: [
      { id: "you", label: "You" },
      { id: "agent", label: "Agents" },
      { id: "run", label: "Runs on its own" },
    ],
  },
  tasks: [
    { id: "open-pipeline-pr", step: "1a", text: "Open the small pipeline PR", groups: { owner: "agent" }, estimate: "55m", status: "done", done: ["2026-12-17T20:00", "2026-12-17T20:55"] },
    { id: "listen-voices", step: "1b", text: "Listen to the recast voice samples and note swaps", groups: { owner: "you" }, estimate: "45m", blocks: ["write-picks"] },
    { id: "post-result", step: "1c", text: "Yes or no: post the rebuild result and close the issue", groups: { owner: "you" }, estimate: "5m", kind: "decision" },
    { id: "write-picks", step: "2", text: "Write the picks file", groups: { owner: "agent" }, estimate: "30m", blocks: ["build-set"] },
    { id: "build-set", step: "2", text: "Build the 16 test recordings", groups: { owner: "run" }, estimate: "1h30m", blocks: ["listen-set"] },
    { id: "listen-set", step: "3", text: "Listen to the new recordings for mistakes", groups: { owner: "you" }, estimate: "45m", blocks: ["draft-bg-pr", "rerun"] },
    { id: "draft-bg-pr", step: "4", text: "Draft the backgrounds PR", groups: { owner: "agent" }, estimate: "30m", blocks: ["approve-bg-pr"] },
    { id: "approve-bg-pr", step: "4", text: "Approve the backgrounds PR", groups: { owner: "you" }, estimate: "10m", kind: "decision" },
    { id: "rerun", step: "5", text: "Rerun the transcripts and the 9 subtitle setups", groups: { owner: "run" }, estimate: "2h", blocks: ["grade"] },
    { id: "grade", step: "6", text: "Grade the subtitles blind and write up the pick", groups: { owner: "agent" }, estimate: "3h", blocks: ["spot-check"] },
    { id: "spot-check", step: "7", text: "Spot-check the grades that decide the pick", groups: { owner: "you" }, estimate: "30m", blocks: ["pick-model"] },
    { id: "pick-model", step: "8", text: "Pick the default model", groups: { owner: "you" }, estimate: "15m", kind: "decision", blocks: ["pin-model"] },
    { id: "pin-model", step: "9", text: "Pin the picked model", groups: { owner: "agent" }, estimate: "15m", kind: "goal", blocks: ["grade-notes"] },
    { id: "cache-fix", step: "Any", text: "Stop the cache cleanup deleting pinned models", groups: { owner: "agent" }, estimate: "1h", filler: true },
    { id: "answer-keys", step: "Any", text: "Answer keys for the 6 real recordings", groups: { owner: "you" }, estimate: "9h", status: "doing", progress: 0.1, filler: true, split: true, blocks: ["grade-notes"] },
    { id: "grade-notes", step: "Later", text: "Grade the notes, stage A then B", groups: { owner: "agent" }, estimate: "4h", split: true, waitsOn: ["Two other plan items"] },
  ],
  notes: [
    { near: "build-set", text: "Runs unattended" },
    { near: "rerun", text: "Can run overnight" },
    { near: "cache-fix", text: "Good filler while the rerun runs" },
  ],
};
