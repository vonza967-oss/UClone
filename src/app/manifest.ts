import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/?app=uclone-core",
    name: "UClone Core",
    short_name: "UClone",
    description:
      "Structured, evidence-backed memory capture for understanding the user.",
    start_url: "/login",
    scope: "/",
    display: "standalone",
    background_color: "#f2ede3",
    theme_color: "#17120f",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
