create table public.bcc_members (
  code text primary key check (code ~ '^[A-Z0-9_-]{1,30}$'),
  alias text not null, owner_id uuid unique references auth.users(id),
  owner_email text, invite_digest text unique, discount_id text,
  marker uuid not null unique default gen_random_uuid(),
  active boolean not null default false
);
create unique index bcc_member_email on public.bcc_members(lower(owner_email));
create table public.bcc_snapshots (
  period text primary key, reviewed_at timestamptz not null, cards jsonb not null
);
alter table public.bcc_members enable row level security;
alter table public.bcc_snapshots enable row level security;
revoke all on public.bcc_members, public.bcc_snapshots from public, anon, authenticated;
grant select,insert,update,delete on public.bcc_members, public.bcc_snapshots to service_role;

insert into public.bcc_members(code,alias,active) values
 ('REV10','REV10',true),('ANDY10','ANDY10',true),
 ('PKMNPATRICK10','PKMNPATRICK10',true),('DENKI10','DENKI10',true);

-- Reject stale writes when overlapping refreshes finish out of order.
create function public.bcc_publish(p_period text,p_at timestamptz,p_cards jsonb)
returns void language sql set search_path='' as $$
  insert into public.bcc_snapshots values(p_period,p_at,p_cards)
  on conflict(period) do update set reviewed_at=excluded.reviewed_at,cards=excluded.cards
  where public.bcc_snapshots.reviewed_at < excluded.reviewed_at;
$$;
revoke all on function public.bcc_publish(text,timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.bcc_publish(text,timestamptz,jsonb) to service_role;

