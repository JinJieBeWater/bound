import { AGENT_NOTES, type AgentToc, type DocumentTexts, type TextPart } from "@bound/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Lore } from "./Lore.ts";
import { Manuscript } from "./Manuscript.ts";
import { Plan } from "./Plan.ts";

const PARTS: ReadonlyArray<TextPart> = ["title", "outline", "text"];

const make = Effect.gen(function* () {
  const plan = yield* Plan;
  const lore = yield* Lore;
  const manuscript = yield* Manuscript;

  const toc = Effect.fn("Agents.toc")(function* () {
    const { title, volumes } = yield* plan.get();
    const result: AgentToc = {
      title,
      notes: yield* manuscript.read({ doc: AGENT_NOTES, part: "text" }),
      volumes,
      lore: yield* lore.list(),
    };
    return result;
  });

  /** Every text of each document, in the order asked; a document in the recycle bin or unknown fails the read. */
  const read = Effect.fn("Agents.read")(function* (docs: ReadonlyArray<string>) {
    return yield* Effect.forEach(docs, (doc) =>
      Effect.gen(function* () {
        const kind = yield* manuscript
          .kindOf({ doc, part: "text" })
          .pipe(Effect.catchTag("NoSuchDocument", () => manuscript.kindOf({ doc, part: "title" })));
        const texts: { -readonly [P in TextPart]?: string } = {};
        for (const part of PARTS) {
          const text = yield* manuscript.read({ doc, part }).pipe(Effect.option);
          if (text._tag === "Some") texts[part] = text.value;
        }
        return { doc, kind, ...texts } satisfies DocumentTexts;
      }),
    );
  });

  return { toc, read };
});

/** What agents read through `bound mcp`. They write only into drafts (`Drafts`). */
export class Agents extends Context.Service<Agents, Effect.Success<typeof make>>()("bound/Agents") {
  static readonly layer = Layer.effect(Agents, make);
}
