import type { Metadata } from "next";
import { OPEN_GRAPH } from "@/components/layouts/TitleLayout";
import EmptyState from "@/components/EmptyState";
import LinkButton from "@/components/Buttons/LinkButton";

// No canonical or og:url: the root layout's "./" would name the missing address (or /_not-found)
export const metadata: Metadata = { title: "Page not found", alternates: { canonical: null }, openGraph: { ...OPEN_GRAPH, url: null } };

// Any URL no route matches. The home page sends a signed-in visitor on to the dashboard.
export default function NotFound() {
  return (
    <main className="w-full min-h-page p-page flex items-center justify-center">
      <EmptyState
        art="nest"
        heading="h1"
        className="max-w-2xl"
        title="Page not found"
        text="There is nothing at this address. The link may be mistyped, or the page may have moved."
      >
        <LinkButton text="Back to CourseNest" href="/" />
      </EmptyState>
    </main>
  );
}
