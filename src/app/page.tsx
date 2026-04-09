import { redirect } from "next/navigation";

import { getCurrentUser } from "@/lib/auth/auth";

export default async function HomePage() {
  const user = await getCurrentUser();

  if (user) {
    redirect("/app");
  }

  redirect("/login");
}
