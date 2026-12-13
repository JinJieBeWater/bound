import { open, test } from "nsh/test";

// Runs with `nsh test --target macos` (processes and the network need a real host) after `bun run --cwd ../server build`.
test("starts the server and talks to it over rpc", async () => {
  const app = await open("./App.tsx", { network: "live" });
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith("服务已连接") || t.startsWith("服务启动失败")), {
    timeout: 20000,
  });
  const status = app.texts().find((t: string) => t.startsWith("服务"));
  if (!status?.startsWith("服务已连接")) throw new Error(status);
});
