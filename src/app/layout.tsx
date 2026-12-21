import type { Metadata } from "next";
import { IBM_Plex_Mono, Mona_Sans } from "next/font/google";
import "./globals.css";
import { DemoProvider } from "@/components/providers/demo-provider";
import { DemoControl } from "@/components/providers/demo-control";
import { MotionProvider } from "@/components/providers/motion-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { ProviderSwitcher } from "@/components/dev/provider-switcher";
import { appConfig } from "@/lib/config";

const monaSans = Mona_Sans({
  subsets: ["latin"],
  variable: "--font-mona",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "HirdUp - Verified skills, reverse hiring",
  description: "Students prove their skills in an assessed technical interview. Recruiters find them by verified score and request interviews.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${monaSans.variable} ${plexMono.variable} h-full antialiased motion-safe:scroll-smooth`}
      suppressHydrationWarning
    >
      <body 
        className="min-h-full flex flex-col bg-bg-primary text-text-primary selection:bg-accent-light selection:text-accent-hover font-sans tabular-nums overflow-x-hidden"
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <DemoProvider>
            <MotionProvider>{children}</MotionProvider>
            {appConfig.devToolsEnabled && (
              <>
                <DemoControl />
                <ProviderSwitcher />
              </>
            )}
            {/* Agentation disabled so the app can boot without loading the package. */}
            {/* {process.env.NODE_ENV === "development" && <Agentation />} */}
          </DemoProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
