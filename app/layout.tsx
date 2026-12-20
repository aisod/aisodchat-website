import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AisodChat — Aisod 3A",
  description:
    "Think deeper. Build faster. AI workspace powered by the Aisod 3A model family.",
  icons: {
    icon: { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
    apple: "/apple-touch-icon.png",
  },
  // Lets iPhone users "Add to Home Screen" as a full-screen app (needed for iOS push)
  appleWebApp: {
    capable: true,
    title: "AisodChat",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#0066FF",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full h-full flex flex-col font-sans bg-[var(--bg-canvas)] text-[var(--ink-primary)] selection:bg-[#0066FF]/15 selection:text-[#0044CC]">
        {children}
      </body>
    </html>
  );
}
