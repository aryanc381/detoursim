import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DetourSim",
  description: "Rehearse the roadwork before you block the road.",
};

// System fonts only: the app must work offline, and next/font/google
// downloads its fonts.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
