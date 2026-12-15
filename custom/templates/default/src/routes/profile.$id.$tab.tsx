import { createFileRoute, notFound } from "@tanstack/react-router";
import { ProfileActivity, ProfilePeople, ProfilePosts, useProfile } from "@/components/profile/views";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createFileRoute("/profile/$id/$tab")({
  loader: ({ params }) => {
    if (!["posts", "activity", "followers", "following"].includes(params.tab)) throw notFound();
    return null;
  },
  component: Tab,
  notFoundComponent: () => <ErrorScreen code="404" />,
  errorComponent: () => <ErrorScreen code="500" />,
});

function Tab() {
  const { id, tab } = Route.useParams();
  const { user, own } = useProfile(id);
  if (!user) return null;
  if (tab === "posts") return <ProfilePosts user={user} own={own} />;
  if (tab === "activity") return <ProfileActivity user={user} own={own} />;
  return <ProfilePeople key={tab} user={user} own={own} kind={tab === "following" ? "following" : "followers"} />;
}
