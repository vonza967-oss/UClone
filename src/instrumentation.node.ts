import { registerOTel } from "@vercel/otel";

declare global {
  var __ucloneTelemetryRegistered: boolean | undefined;
}

if (!globalThis.__ucloneTelemetryRegistered) {
  registerOTel({
    serviceName: "uclone-core",
  });

  globalThis.__ucloneTelemetryRegistered = true;
}
