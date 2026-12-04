import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Disclaimer } from "@/components/Disclaimer";

export const metadata: Metadata = {
  title: "Medround — daily medical trivia",
  description:
    "Seven open-ended medical prompts a day. Rarer answers earn more carrots. Climb from Bandage to Surgeon. For education and entertainment — not clinical advice.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#faf6ee",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-cream text-ink antialiased">
        <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col px-4">
          <main className="flex-1 pb-4">{children}</main>
          <Disclaimer />
        </div>
      </body>
    </html>
  );
}
