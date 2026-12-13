import type { ToolSpec } from "../llm/index.js";
import { handOff, mentionGroup } from "../channelhandoff.js";
import type { BuiltinTool } from "./tools.js";

/**
 * Spec 09 V1-013 (channelhandoff.ts): in a Slack or Discord thread, hand the request to another bot of the owner turned on
 * in the same channel, or call a group of people the owner named for that channel. Kept apart from tools-room.ts; the
 * rules (who, how often, how many hops) live in channelhandoff.ts and are decided from what the server recorded.
 */
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

export const channelHandoffTools: BuiltinTool[] = [
  {
    spec: {
      name: "channel_handoff",
      description: "Only while you answer in a Slack or Discord group conversation: hand the person's request to another of your owner's bots turned on in the same channel, when it is clearly better placed. The hand-off is posted visibly in the thread and the other bot answers there. This ends your turn.",
      inputSchema: obj({ to: str("The other bot's name"), message: str("What you hand over and what you need back, in one or two sentences") }, ["to", "message"]),
    },
    activity: "messaging", label: "Handing over in a channel",
    run: (a, c) => handOff({ bot: c.bot, user: c.user, thread: c.thread }, a.to, a.message),
  },
  {
    spec: {
      name: "channel_mention",
      description: "Only while you answer in a Slack or Discord group conversation: post a message in the thread that mentions a group of people your owner named for this channel (for example to ask them for a decision). Use only the group names you were given.",
      inputSchema: obj({ group: str("The group's name, as given"), message: str("What you need from them, in one or two sentences") }, ["group", "message"]),
    },
    activity: "messaging", label: "Calling people in a channel",
    run: (a, c) => mentionGroup({ bot: c.bot, user: c.user, thread: c.thread }, a.group, a.message),
  },
];
