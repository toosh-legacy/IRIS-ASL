import type { Metadata, Viewport } from "next";
import "@fontsource-variable/hanken-grotesk";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "SignMind", template: "%s | SignMind" },
  description:
    "ASL-first conversation support for therapy-style sessions: live captions and a source-linked memory the signer controls. Fictional demo, not for clinical use.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#121c22" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="antialiased">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
