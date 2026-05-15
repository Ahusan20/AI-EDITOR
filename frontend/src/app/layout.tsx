import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Editor",
  description: "A local autonomous coding workspace with Ollama, Monaco, files, and terminal tools.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
