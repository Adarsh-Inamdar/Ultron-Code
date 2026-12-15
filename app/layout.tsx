import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

const unbounded = localFont({
  src: "./fonts/unbounded-800.woff2",
  variable: "--font-unbounded",
  weight: "800",
  display: "swap",
});
const grotesk = localFont({
  src: "./fonts/space-grotesk-500-700.woff2",
  variable: "--font-grotesk",
  weight: "500 700",
  display: "swap",
});
const inter = localFont({
  src: "./fonts/inter-var.woff2",
  variable: "--font-inter",
  weight: "400 700",
  display: "swap",
});
const jetbrains = localFont({
  src: "./fonts/jetbrains-mono-var.woff2",
  variable: "--font-jetbrains",
  weight: "400 700",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ULTRON",
  description: "Personal voice-first AI command center.",
  applicationName: "ULTRON",
};

export const viewport: Viewport = {
  themeColor: "#060912",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${unbounded.variable} ${grotesk.variable} ${inter.variable} ${jetbrains.variable} antialiased`}
    >
      <body>{children}</body>
    </html>
  );
}
