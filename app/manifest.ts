import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AisodChat",
    short_name: "AisodChat",
    description: "Think deeper. Build faster. AI workspace powered by Aisod 3A.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#0066FF",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
