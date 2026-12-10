import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "2-7 NL Single Draw",
  description: "Internal poker table. Play chips only.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
