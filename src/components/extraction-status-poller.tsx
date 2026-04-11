"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function ExtractionStatusPoller({
  enabled,
  intervalMs = 2000,
}: {
  enabled: boolean;
  intervalMs?: number;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const interval = setInterval(() => {
      router.refresh();
    }, intervalMs);

    return () => {
      clearInterval(interval);
    };
  }, [enabled, intervalMs, router]);

  return null;
}
