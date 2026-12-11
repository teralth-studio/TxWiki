import { createFileRoute, notFound } from "@tanstack/react-router";
import { AccountSection, ConnectionsSection, NotificationsSection, PasswordSection, PublicSection, SecuritySection, SummarySection } from "@/components/settings/sections";
import { ErrorScreen } from "@/components/common/error-page";

const SECTIONS = ["summary", "settings", "public", "notifications", "connections", "security", "password"];

export const Route = createFileRoute("/settings/$section")({
  loader: ({ params }) => {
    if (!SECTIONS.includes(params.section)) throw notFound();
    return null;
  },
  component: Section,
  notFoundComponent: () => <ErrorScreen code="404" />,
  errorComponent: () => <ErrorScreen code="500" />,
});

function Section() {
  const { section } = Route.useParams();
  switch (section) {
    case "settings":
      return <AccountSection />;
    case "public":
      return <PublicSection />;
    case "notifications":
      return <NotificationsSection />;
    case "connections":
      return <ConnectionsSection />;
    case "password":
      return <PasswordSection />;
    case "security":
      return <SecuritySection />;
    default:
      return <SummarySection />;
  }
}
