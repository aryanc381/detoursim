import type { Metadata } from "next";
// Bundled fonts, not next/font/google: the app must work offline.
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-devanagari";
import "@fontsource-variable/noto-serif-devanagari";
import { LanguageSync } from "@/lib/i18n/client";
import "./globals.css";

export const metadata: Metadata = {
  title: "DetourSim",
  description: "Rehearse the roadwork before you block the road.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <LanguageSync />
        {children}
      </body>
    </html>
  );
}
