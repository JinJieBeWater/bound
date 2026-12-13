import { mount, signal, Text, View } from "nsh";
import { Application } from "nsh/desktop";
import { serverInfo, startServer, type RunningServer } from "./src/server.ts";

// A verification client only: it starts the server, talks to it once, and stops it on quit.
// The real screens wait for the frontend design.
function App() {
  const status = signal("正在启动服务…");
  let server: RunningServer | undefined;

  startServer((line) => console.log(`[server] ${line}`))
    .then(async (running) => {
      server = running;
      const info = await serverInfo(running.port);
      status.set(`服务已连接：bunsho-server ${info.version}，端口 ${running.port}`);
    })
    .catch((error: unknown) => status.set(`服务启动失败：${String(error)}`));

  Application.on("quit", () => server?.stop());

  return (
    <View class="flex-1 items-center justify-center bg-background">
      <Text testID="status" class="text-sm text-muted-foreground">
        {status()}
      </Text>
    </View>
  );
}

mount(App);
