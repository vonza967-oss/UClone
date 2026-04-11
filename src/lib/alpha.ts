export const TEST_DATA_RESET_CONFIRMATION = "RESET";

export function isTestDataResetEnabled() {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.UCLONE_ENABLE_TEST_RESET === "1" ||
    process.env.UCLONE_ENABLE_TEST_RESET === "true"
  );
}
