export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { validateServerEnv } = await import("./lib/env");
  validateServerEnv();

  if (
    process.env.UCLONE_TELEMETRY_DISABLED === "1" ||
    process.env.UCLONE_TELEMETRY_DISABLED === "true"
  ) {
    return;
  }

  await import("./instrumentation.node");
}
