import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest & {
  share_target?: {
    action: string;
    method: string;
    params: { title: string; text: string; url: string };
  };
} {
  return {
    name: "ULTRON",
    short_name: "ULTRON",
    description: "Personal voice-first AI command center.",
    start_url: "/core",
    display: "standalone",
    background_color: "#060912",
    theme_color: "#060912",
    icons: [
      {
        src: "/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
    share_target: {
      action: "/notes",
      method: "GET",
      params: {
        title: "shareTitle",
        text: "shareText",
        url: "shareUrl",
      },
    },
  };
}
