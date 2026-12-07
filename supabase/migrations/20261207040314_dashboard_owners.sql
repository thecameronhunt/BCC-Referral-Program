create table public.bcc_dashboard_owners (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.bcc_dashboard_owners enable row level security;
revoke all on public.bcc_dashboard_owners from public, anon, authenticated, service_role;
grant select on public.bcc_dashboard_owners to service_role;
