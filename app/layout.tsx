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
  title: "Watchtower — AI operations, with authority",
  description: "A considered workspace for building and operating AI agents.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
