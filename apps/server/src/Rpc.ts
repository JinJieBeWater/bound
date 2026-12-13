import * as Effect from "effect/Effect";
import { BunshoRpcs } from "@bunsho/contracts";

export const VERSION = "0.1.0";

export const RpcHandlers = BunshoRpcs.toLayer({
  ServerInfo: () => Effect.succeed({ version: VERSION }),
});
