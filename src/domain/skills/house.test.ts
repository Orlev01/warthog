// "Using Warthog", the house skill (src/domain/skills/house.ts). These pin two lines of its
// guidance the founder asked for on 27 Nov 2026, after ChatGPT, holding an old copy of Warthog's
// tools, said Warthog couldn't create a calendar event and pointed to ChatGPT's own Outlook
// integration instead.

import { test } from "node:test";
import assert from "node:assert/strict";

import { HOUSE_GUIDANCE, HOUSE_RULES, houseInstructions } from "./house";

test("an agent whose app holds an old copy of Warthog's tools asks for a refresh, not says Warthog can't", () => {
  const line = HOUSE_GUIDANCE.split("\n").find((l) => l.includes("old copy of Warthog's tools"));
  assert.ok(line, "the guidance names the old tool list");
  assert.match(line, /find_tools and call_tool aren't in your tool list/);
  assert.match(line, /get_context allows something you have no tool for/);
  assert.match(line, /refresh Warthog in your app's settings, or disconnect and reconnect it/);
  assert.match(line, /Don't tell them Warthog can't do it\./);
});

test("a service connected in Warthog is used through Warthog, and a switched-off one is fixed in Warthog", () => {
  const line = HOUSE_GUIDANCE.split("\n").find((l) => l.includes("through Warthog, so their approvals"));
  assert.ok(line, "the guidance says to use services through Warthog");
  assert.match(line, /approvals, rules and Activity apply/);
  assert.match(line, /say what to change in Warthog \(this agent's page under Agents, or Connectors\)/);
  assert.match(line, /rather than suggesting they connect it to your app as well\./);
});

test("both lines reach every agent in get_context's instructions while the skill is Warthog's wording", () => {
  const instructions = houseInstructions(HOUSE_GUIDANCE);
  assert.ok(instructions.includes("old copy of Warthog's tools"));
  assert.ok(instructions.includes("Use the person's services through Warthog"));
});

// 30 Nov 2026: the founder asked ChatGPT, through "Ask for more detail", for a different invitation
// title. The rule said only "don't send it again", which reads as forbidding the changed request
// the person asked for. The rule now points agents at check_approval's next for that case.
test("the pending-approval rule says what to do when the person asks for more detail", () => {
  const rule = HOUSE_RULES.find((r) => r.startsWith("When Warthog tells you a request is pending approval"));
  assert.ok(rule, "the pending-approval rule is still there");
  assert.match(rule, /wait for the decision with check_approval/);
  assert.match(rule, /If they ask for more detail, follow check_approval's next/);
  assert.match(rule, /make the request again with their changes/);
  assert.match(rule, /Never ask them to approve by replying to a message, SMS or email\./);
});
