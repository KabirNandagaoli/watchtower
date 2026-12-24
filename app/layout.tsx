import type { Metadata } from "next";
import "./globals.css";
import "./stage3.css";
import "./stage4.css";
import "./stage5.css";
import "./stage6.css";
import "./stage7.css";
import "./stage9.css";
import "./stage10.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://watchtower-ashy.vercel.app"),
  title: "Watchtower — AI operations, with authority",
  description:
    "Watchtower is an AI agent control plane for building, managing and operating agents with permissions, human approvals and clear activity history.",
  openGraph: {
    type: "website",
    siteName: "Watchtower",
    title: "Watchtower — AI operations, with authority",
    description:
      "An AI agent control plane built around permissions, human approvals and clear activity history.",
    url: "/",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Watchtower — AI operations, with authority" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Watchtower — AI operations, with authority",
    description:
      "An AI agent control plane built around permissions, human approvals and clear activity history.",
    images: ["/opengraph-image"],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
