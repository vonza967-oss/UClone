import { headers } from "next/headers";

import { AppShell } from "@/components/app-shell";
import { requireCurrentUser } from "@/lib/auth/auth";

export default async function AuthenticatedLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireCurrentUser();
  const pathname = (await headers()).get("x-pathname") ?? "/app";

  return (
    <AppShell userName={user.name} pathname={pathname}>
      {children}
    </AppShell>
  );
}
