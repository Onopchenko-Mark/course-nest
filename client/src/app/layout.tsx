import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "react-hot-toast";
import Navigation from "@/components/layouts/Nav/Navigation";
import { SESSION_HINT_SCRIPT } from "@/utils/sessionHint";
import { SITE_URL } from "@/utils/siteUrl";
import { TITLE_TEMPLATE } from "@/components/layouts/TitleLayout";

const inter = Inter({ subsets: ["latin"] });

const description =
  "CourseNest is a learning management system for programming courses: modules, assignments, quizzes, a gradebook, live notes and coding exercises.";

// The home page's title: every other page sets its own (see TitleLayout.tsx)
const title = "CourseNest - run a programming course in one place";

// Pages set only a title; link previews use opengraph-image.png beside this file.
// "./" is each page's own URL on SITE_URL.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: title, template: TITLE_TEMPLATE },
  description,
  applicationName: "CourseNest",
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName: "CourseNest", url: "./", title, description },
  twitter: { card: "summary_large_image", title, description },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The head script may add data-session to <html> before React hydrates (src/utils/sessionHint.ts)
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SESSION_HINT_SCRIPT }} />
      </head>
      <body className={`${inter.className} antialiased bg-lms-white`}>
        <AuthProvider>
          <Navigation />
          {children}
        </AuthProvider>
        {/* Toaster is for react-hot-toast popup notifications to be usable anywhere in the app */}
        <Toaster />
      </body>
    </html>
  );
}
