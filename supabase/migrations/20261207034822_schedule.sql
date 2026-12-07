create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;
select vault.create_secret(replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),'bcc_referral_scheduler')
where not exists(select 1 from vault.secrets where name='bcc_referral_scheduler');
create function public.bcc_check_scheduler(p_token text) returns boolean language sql security definer stable set search_path='' as $$
 select exists(select 1 from vault.decrypted_secrets where name='bcc_referral_scheduler' and decrypted_secret=p_token);
$$;
revoke all on function public.bcc_check_scheduler(text) from public,anon,authenticated;
grant execute on function public.bcc_check_scheduler(text) to service_role;
-- 12:17 UTC daily, 6:17 or 7:17 a.m. in Nashville.
select cron.schedule('bcc-referral-refresh','17 12 * * *',$job$
 select net.http_post(url:='https://gwnhuvdbaghcynbafpxo.supabase.co/functions/v1/referral',
 headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='bcc_referral_scheduler')),
 body:='{"action":"refresh"}'::jsonb,timeout_milliseconds:=120000);
$job$);

