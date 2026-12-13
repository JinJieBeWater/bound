import * as Schema from "effect/Schema";
import { Rpc, RpcGroup } from "effect/rpc";

export const ServerInfo = Schema.Struct({ version: Schema.String });
export type ServerInfo = typeof ServerInfo.Type;

export class BunshoRpcs extends RpcGroup.make(
  Rpc.make("ServerInfo", { success: ServerInfo }),
) {}
