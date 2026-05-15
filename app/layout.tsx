import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KBS/MBC 스포츠 편성표",
  description: "KBS N SPORTS와 MBC SPORTS+ 편성표 대시보드",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
