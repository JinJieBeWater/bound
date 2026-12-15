import * as Schema from "effect/Schema";
import { LoreEntry } from "./lore.ts";
import { PlanVolume } from "./plan.ts";

/** What an agent reads first: the book's volumes and chapters, its lore, and what the writer tells agents. */
export const AgentToc = Schema.Struct({
  title: Schema.String,
  /** The writer's notes for agents (the `agent-notes` text). */
  notes: Schema.String,
  volumes: Schema.Array(PlanVolume),
  lore: Schema.Array(LoreEntry),
});
export type AgentToc = typeof AgentToc.Type;

/** Every text of one document; a part it does not have is left out. */
export const DocumentTexts = Schema.Struct({
  doc: Schema.String,
  kind: Schema.Literals(["chapter", "volume", "lore", "book"]),
  title: Schema.optional(Schema.String),
  outline: Schema.optional(Schema.String),
  text: Schema.optional(Schema.String),
});
export type DocumentTexts = typeof DocumentTexts.Type;
