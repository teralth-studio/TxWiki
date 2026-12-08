import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { ProfileActivity, ProfilePeople, ProfilePosts, useProfile } from "@/components/profile/views";
import { ErrorScreen } from "@/components/common/error-page";

export const Route = createFileRoute("/profile/$id/$tab")({
  loader: ({ params }) => {
    if (params.tab === "feed") throw redirect({ to: "/profile/$id/$tab", params: { id: params.id, tab: "posts" }, replace: true });
    if (params.tab === "profile") throw redirect({ to: "/profile/$id", params: { id: params.id }, replace: true });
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
