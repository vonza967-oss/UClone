import type { NextRequest } from "next/server";
import { getAppUrl } from "@/lib/app-origin";
import { updateSupabaseSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const { response, user, redirect } = await updateSupabaseSession(request);

  if (!user && pathname.startsWith("/app")) {
    const loginUrl = getAppUrl(request, "/login");
    return redirect(loginUrl);
  }

  if (user && pathname === "/login") {
    const appUrl = getAppUrl(request, "/app");
    return redirect(appUrl);
  }

  return response;
}

export const config = {
  matcher: ["/app/:path*", "/login"],
};
