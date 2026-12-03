import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import "./globals.css";
import { DemoProvider } from "@/components/providers/demo-provider";
import { DemoControl } from "@/components/providers/demo-control";
import { PageTransition } from "@/components/ui/page-transition";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { ProviderSwitcher } from "@/components/dev/provider-switcher";
import { appConfig } from "@/lib/config";

// Inter with its optical-size axis: the display cut for big headlines, the text cut for body.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  axes: ["opsz"],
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
      className={`${inter.variable} ${plexMono.variable} h-full antialiased light scroll-smooth`}
      suppressHydrationWarning
    >
      <body 
        className="min-h-full flex flex-col bg-bg-primary text-text-primary selection:bg-accent-light selection:text-accent-hover font-sans overflow-x-hidden"
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <DemoProvider>
            <PageTransition>
              {children}
            </PageTransition>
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
