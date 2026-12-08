import { createFileRoute } from "@tanstack/react-router";
import { ProfileAbout, useProfile } from "@/components/profile/views";

export const Route = createFileRoute("/profile/$id/")({
  component: About,
});

function About() {
  const { id } = Route.useParams();
  const { user, own } = useProfile(id);
  return user ? <ProfileAbout user={user} own={own} /> : null;
}
