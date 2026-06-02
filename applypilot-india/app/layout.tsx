import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import { cn } from "@/lib/utils/cn";
import { APP_NAME } from "@/lib/utils/constants";

const fontSans = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const fontMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: APP_NAME,
    template: `%s · ${APP_NAME}`,
  },
  description:
    "India-first AI Job Application Copilot. ATS match scoring, tailored resumes, recruiter messages — all running locally on your machine.",
  applicationName: APP_NAME,
  authors: [{ name: APP_NAME }],
  keywords: [
    "ApplyPilot India",
    "AI resume builder",
    "ATS resume",
    "job application copilot",
    "recruiter message generator",
    "tailored resume India",
  ],
  robots: { index: false, follow: false }, // local-first MVP — don't index
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)",  color: "#0b1120" },
  ],
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          "min-h-screen bg-background font-sans text-foreground antialiased",
          fontSans.variable,
          fontMono.variable,
        )}
      >
        {children}
        <Toaster
          richColors
          position="top-right"
          closeButton
          toastOptions={{ duration: 4500 }}
        />
      </body>
    </html>
  );
}
