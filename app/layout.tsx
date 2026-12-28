import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "Voice — Local JavaScript Interviewer", description: "Practice JavaScript interviews with local speech and evidence-based feedback." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
