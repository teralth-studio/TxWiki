import { createFileRoute, redirect } from '@tanstack/react-router';

export const Route = createFileRoute('/user/$id')({
  beforeLoad: ({ params }) => { throw redirect({ to: '/profile/$id', params, replace: true }); },
});
