import { clearSession } from "@/lib/auth/session";
import { redirectWithNotice } from "@/lib/http";

export async function POST(request: Request) {
  await clearSession();
  return redirectWithNotice(request, "/login", "Signed out successfully.");
}
