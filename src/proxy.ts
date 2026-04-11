import type { NextRequest } from "next/server";
import { updateSupabaseSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const { response, user, redirect } = await updateSupabaseSession(request);

  if (!user && pathname.startsWith("/app")) {
    const loginUrl = new URL("/login", request.url);
    return redirect(loginUrl);
  }

  if (user && pathname === "/login") {
    const appUrl = new URL("/app", request.url);
    return redirect(appUrl);
  }

  return response;
}

export const config = {
  matcher: ["/app/:path*", "/login"],
};
