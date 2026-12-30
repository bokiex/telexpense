-- Card statements deployment: eight migrations in chronological order.
-- Requires the pre-card-statements application schema to already exist.
-- Running in the SQL Editor does not record Supabase migration history.
-- Do not run over a database with newer, incompatible schema changes.

BEGIN;

-- Migration: 20261101091226_card_statement_snapshots.sql
-- The composite foreign key prevents a privileged application write from attaching
-- one user's statement to another user's account.
create unique index if not exists accounts_id_telegram_user_id_idx on public.accounts (id, telegram_user_id);

create table if not exists public.card_statement_snapshots (
  id bigint generated always as identity primary key,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  account_id bigint not null,
  closing_date date not null,
  due_date date not null,
  original_amount_cents integer not null check (original_amount_cents >= 0),
  remaining_amount_cents integer not null check (remaining_amount_cents >= 0 and remaining_amount_cents <= original_amount_cents),
  created_at timestamptz not null default now(),
  foreign key (account_id, telegram_user_id) references public.accounts(id, telegram_user_id) on delete cascade,
  unique (account_id, closing_date)
);
alter table public.card_statement_snapshots enable row level security;

-- Migration: 20261101100530_card_statement_payment_baselines.sql
-- NULL denotes a legacy snapshot whose historical payment amounts are unknown.
alter table public.card_statement_snapshots
  add column if not exists payment_baseline jsonb;

-- Exactly two owned, balanced legs, from a bank to a card. A changed or
-- deleted group disappears here but remains in the immutable snapshot baseline.
create or replace function public.card_statement_payments(target_user_id bigint)
returns table (group_id uuid, account_id bigint, amount_cents bigint)
language sql stable security invoker set search_path = ''
as $$
  select t.transfer_group_id,
    max(t.account_id) filter (where a.account_type = 'card' and t.amount_cents > 0),
    sum(t.amount_cents) filter (where a.account_type = 'card' and t.amount_cents > 0)
  from public.transactions t
  left join public.accounts a on a.id = t.account_id and a.telegram_user_id = t.telegram_user_id
  where t.telegram_user_id = target_user_id and t.transfer_group_id is not null
  group by t.transfer_group_id
  having count(*) = 2 and sum(t.amount_cents) = 0
    and count(*) filter (where a.account_type = 'bank' and t.amount_cents < 0) = 1
    and count(*) filter (where a.account_type = 'card' and t.amount_cents > 0) = 1;
$$;

-- One statement-level MVCC snapshot captures both the insertion and all groups.
create or replace function public.create_card_statement_snapshot(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language sql volatile security invoker set search_path = ''
as $$
  insert into public.card_statement_snapshots
    (telegram_user_id, account_id, closing_date, due_date, original_amount_cents, remaining_amount_cents, payment_baseline)
  select target_user_id, a.id, target_closing_date, target_due_date, target_original_cents, target_remaining_cents,
    coalesce((select jsonb_agg(jsonb_build_object('groupId', p.group_id, 'amountCents', p.amount_cents) order by p.group_id)
              from public.card_statement_payments(target_user_id) p where p.account_id = a.id), '[]'::jsonb)
  from public.accounts a
  where a.telegram_user_id = target_user_id and a.id = target_account_id and a.account_type = 'card'
  returning id;
$$;

-- Explicitly re-enter a legacy snapshot using an authoritative current amount.
-- Never overwrite a snapshot whose baseline is already known.
create or replace function public.rebaseline_legacy_card_statement(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language sql volatile security invoker set search_path = ''
as $$
  update public.card_statement_snapshots s
  set due_date = target_due_date, original_amount_cents = target_original_cents,
      remaining_amount_cents = target_remaining_cents,
      payment_baseline = coalesce((select jsonb_agg(jsonb_build_object('groupId', p.group_id, 'amountCents', p.amount_cents) order by p.group_id)
        from public.card_statement_payments(target_user_id) p where p.account_id = s.account_id), '[]'::jsonb)
  where s.telegram_user_id = target_user_id and s.account_id = target_account_id
    and s.closing_date = target_closing_date and s.payment_baseline is null
    and exists (select 1 from public.accounts a where a.id = s.account_id
      and a.telegram_user_id = target_user_id and a.account_type = 'card')
  returning s.id;
$$;

-- A single database statement gives status a consistent view of statements and
-- grouped transfers, even while another request edits or deletes a payment.
create or replace function public.read_card_statement_inputs(target_user_id bigint)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'statements', coalesce((select jsonb_agg(to_jsonb(s) order by s.closing_date, s.id)
      from public.card_statement_snapshots s where s.telegram_user_id = target_user_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('groupId', p.group_id, 'accountId', p.account_id, 'amountCents', p.amount_cents))
      from public.card_statement_payments(target_user_id) p), '[]'::jsonb)
  );
$$;

revoke all on function public.card_statement_payments(bigint) from public, anon, authenticated;
revoke all on function public.create_card_statement_snapshot(bigint, bigint, date, date, integer, integer) from public, anon, authenticated;
revoke all on function public.read_card_statement_inputs(bigint) from public, anon, authenticated;
revoke all on function public.rebaseline_legacy_card_statement(bigint, bigint, date, date, integer, integer) from public, anon, authenticated;
grant execute on function public.card_statement_payments(bigint) to service_role;
grant execute on function public.create_card_statement_snapshot(bigint, bigint, date, date, integer, integer) to service_role;
grant execute on function public.read_card_statement_inputs(bigint) to service_role;
grant execute on function public.rebaseline_legacy_card_statement(bigint, bigint, date, date, integer, integer) to service_role;

-- Migration: 20261101101958_card_statement_active_accounts.sql
-- Non-card accounts cannot be recovered as cards. Keep their
-- snapshots for if the account becomes a card again, but exclude them from
-- card status until then. Both reads remain in the same MVCC snapshot.
create or replace function public.read_card_statement_inputs(target_user_id bigint)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'statements', coalesce((select jsonb_agg(to_jsonb(s) order by s.closing_date, s.id)
      from public.card_statement_snapshots s
      join public.accounts a on a.id = s.account_id and a.telegram_user_id = s.telegram_user_id
      where s.telegram_user_id = target_user_id and a.account_type = 'card'), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('groupId', p.group_id, 'accountId', p.account_id, 'amountCents', p.amount_cents))
      from public.card_statement_payments(target_user_id) p), '[]'::jsonb)
  );
$$;

-- Migration: 20261101102852_card_statement_stable_source.sql
-- Recognize current bank-to-card payments and payments captured on the same
-- card's baseline even if their source account type later changes. New non-bank
-- transfers are not payments. Both legs must remain owned and balanced.
create or replace function public.card_statement_payments(target_user_id bigint)
returns table (group_id uuid, account_id bigint, amount_cents bigint)
language sql stable security invoker set search_path = ''
as $$
  with groups as (
    select t.transfer_group_id as group_id,
      max(t.account_id) filter (where a.account_type = 'card' and t.amount_cents > 0) as account_id,
      sum(t.amount_cents) filter (where a.account_type = 'card' and t.amount_cents > 0) as amount_cents,
      bool_or(a.account_type = 'bank' and t.amount_cents < 0) as bank_source
    from public.transactions t
    left join public.accounts a on a.id = t.account_id and a.telegram_user_id = t.telegram_user_id
    where t.telegram_user_id = target_user_id and t.transfer_group_id is not null
    group by t.transfer_group_id
    having count(*) = 2 and sum(t.amount_cents) = 0
      and count(*) filter (where a.id is not null and t.amount_cents < 0) = 1
      and count(*) filter (where a.account_type = 'card' and t.amount_cents > 0) = 1
  )
  select g.group_id, g.account_id, g.amount_cents
  from groups g
  where g.bank_source or exists (
    select 1 from public.card_statement_snapshots s
    where s.telegram_user_id = target_user_id and s.account_id = g.account_id
      and s.payment_baseline @> jsonb_build_array(jsonb_build_object('groupId', g.group_id::text))
  );
$$;

-- Migration: 20261101105150_card_statement_source_identity.sql
-- Older baselines lack source identity. Do not guess it from a potentially
-- edited transfer: only baselines captured below can preserve a non-bank source.
create or replace function public.card_statement_payments(target_user_id bigint)
returns table (group_id uuid, account_id bigint, amount_cents bigint)
language sql stable security invoker set search_path = ''
as $$
  with groups as (
    select t.transfer_group_id as group_id,
      max(t.account_id) filter (where a.account_type = 'card' and t.amount_cents > 0) as account_id,
      max(t.account_id) filter (where a.id is not null and t.amount_cents < 0) as source_account_id,
      sum(t.amount_cents) filter (where a.account_type = 'card' and t.amount_cents > 0) as amount_cents,
      bool_or(a.account_type = 'bank' and t.amount_cents < 0) as bank_source
    from public.transactions t
    left join public.accounts a on a.id = t.account_id and a.telegram_user_id = t.telegram_user_id
    where t.telegram_user_id = target_user_id and t.transfer_group_id is not null
    group by t.transfer_group_id
    having count(*) = 2 and sum(t.amount_cents) = 0
      and count(*) filter (where a.id is not null and t.amount_cents < 0) = 1
      and count(*) filter (where a.account_type = 'card' and t.amount_cents > 0) = 1
  )
  select g.group_id, g.account_id, g.amount_cents
  from groups g
  where g.bank_source or exists (
    select 1 from public.card_statement_snapshots s
    where s.telegram_user_id = target_user_id and s.account_id = g.account_id
      and s.payment_baseline @> jsonb_build_array(jsonb_build_object('groupId', g.group_id::text, 'sourceAccountId', g.source_account_id))
  );
$$;

-- Payments are validated by card_statement_payments; the negative leg is unique.
create or replace function public.card_statement_payment_baseline(target_user_id bigint, target_account_id bigint)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('groupId', p.group_id, 'amountCents', p.amount_cents,
    'sourceAccountId', t.account_id) order by p.group_id), '[]'::jsonb)
  from public.card_statement_payments(target_user_id) p
  join public.transactions t on t.telegram_user_id = target_user_id and t.transfer_group_id = p.group_id and t.amount_cents < 0
  where p.account_id = target_account_id;
$$;

create or replace function public.create_card_statement_snapshot(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language sql volatile security invoker set search_path = ''
as $$
  insert into public.card_statement_snapshots
    (telegram_user_id, account_id, closing_date, due_date, original_amount_cents, remaining_amount_cents, payment_baseline)
  select target_user_id, a.id, target_closing_date, target_due_date, target_original_cents, target_remaining_cents,
    public.card_statement_payment_baseline(target_user_id, a.id)
  from public.accounts a
  where a.telegram_user_id = target_user_id and a.id = target_account_id and a.account_type = 'card'
  returning id;
$$;

create or replace function public.rebaseline_legacy_card_statement(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language sql volatile security invoker set search_path = ''
as $$
  update public.card_statement_snapshots s
  set due_date = target_due_date, original_amount_cents = target_original_cents,
      remaining_amount_cents = target_remaining_cents,
      payment_baseline = public.card_statement_payment_baseline(target_user_id, s.account_id)
  where s.telegram_user_id = target_user_id and s.account_id = target_account_id
    and s.closing_date = target_closing_date and s.payment_baseline is null
    and exists (select 1 from public.accounts a where a.id = s.account_id
      and a.telegram_user_id = target_user_id and a.account_type = 'card')
  returning s.id;
$$;

revoke all on function public.card_statement_payment_baseline(bigint, bigint) from public, anon, authenticated;
grant execute on function public.card_statement_payment_baseline(bigint, bigint) to service_role;

-- Migration: 20261101111855_persistent_transfer_payment_classification.sql
-- Preserve the account roles at the time a transfer is made, rather than
-- inferring payment status from mutable account metadata or statement history.
alter table public.transactions add column if not exists transfer_account_type text;

-- Captured baselines establish the destination card role even if the card was
-- reclassified. A captured source identity also establishes the bank role;
-- source-less old baselines cannot establish a non-bank source was a payment.
update public.transactions t
set transfer_account_type = case
  when t.amount_cents > 0 and exists (
    select 1 from public.card_statement_snapshots s
    where s.telegram_user_id = t.telegram_user_id and s.account_id = t.account_id
      and s.payment_baseline @> jsonb_build_array(jsonb_build_object('groupId', t.transfer_group_id::text))
  ) then 'card'
  when t.amount_cents < 0 and exists (
    select 1 from public.transactions destination
    join public.card_statement_snapshots s
      on s.telegram_user_id = t.telegram_user_id and s.account_id = destination.account_id
    where destination.telegram_user_id = t.telegram_user_id
      and destination.transfer_group_id = t.transfer_group_id and destination.amount_cents > 0
      and s.payment_baseline @> jsonb_build_array(jsonb_build_object(
        'groupId', t.transfer_group_id::text, 'sourceAccountId', t.account_id))
  ) then 'bank'
  else a.account_type end
from public.accounts a
where t.transfer_group_id is not null and t.transfer_account_type is null
  and a.id = t.account_id and a.telegram_user_id = t.telegram_user_id;

-- The trigger covers both ordinary grouped inserts and both recurring
-- materializers. Account metadata changes never rewrite historical roles.
create or replace function public.capture_transfer_account_type()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.transfer_group_id is null then
    new.transfer_account_type := null;
  elsif tg_op = 'INSERT' or old.account_id is distinct from new.account_id
      or old.transfer_group_id is distinct from new.transfer_group_id
      or old.telegram_user_id is distinct from new.telegram_user_id then
    select a.account_type into new.transfer_account_type from public.accounts a
    where a.id = new.account_id and a.telegram_user_id = new.telegram_user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists capture_transfer_account_type on public.transactions;
create trigger capture_transfer_account_type before insert or update on public.transactions
for each row execute function public.capture_transfer_account_type();

-- Reclassify both roles only when an edit changes either account identity.
-- Amount, date and description edits preserve the original classification.
create or replace function public.update_transfer_group(
  target_user_id bigint, target_transfer_group_id uuid, from_account_id bigint,
  to_account_id bigint, transfer_description text, transfer_amount_cents integer,
  transfer_occurred_on date, transfer_savings_allocation boolean
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  destination_kind text;
  source_type text;
  destination_type text;
  old_source bigint;
  old_destination bigint;
begin
  perform 1 from public.transactions where telegram_user_id = target_user_id
    and transfer_group_id = target_transfer_group_id order by id for update;
  if (select count(*) <> 2 from public.transactions where telegram_user_id = target_user_id and transfer_group_id = target_transfer_group_id) then
    raise exception 'Transfer group is not available.';
  end if;
  select max(account_id) filter (where amount_cents < 0), max(account_id) filter (where amount_cents > 0)
    into old_source, old_destination from public.transactions
    where telegram_user_id = target_user_id and transfer_group_id = target_transfer_group_id;
  select account_type into source_type from public.accounts where telegram_user_id = target_user_id and id = from_account_id;
  select account_type into destination_type from public.accounts where telegram_user_id = target_user_id and id = to_account_id;
  if source_type is null then raise exception 'Source account is not available.'; end if;
  if destination_type is null then raise exception 'Destination account is not available.'; end if;
  destination_kind := case when destination_type = 'investment' then 'investment' else 'transfer' end;
  update public.transactions
  set kind = 'expense', category = null, category_id = null, subcategory_id = null,
      account_id = from_account_id, description = transfer_description, amount_cents = -transfer_amount_cents,
      occurred_on = transfer_occurred_on, savings_allocation = transfer_savings_allocation
  where telegram_user_id = target_user_id and transfer_group_id = target_transfer_group_id and amount_cents < 0;
  if not found then raise exception 'Transfer source leg is not available.'; end if;
  update public.transactions
  set kind = destination_kind, category = null, category_id = null, subcategory_id = null,
      account_id = to_account_id, description = transfer_description, amount_cents = transfer_amount_cents,
      occurred_on = transfer_occurred_on, savings_allocation = transfer_savings_allocation
  where telegram_user_id = target_user_id and transfer_group_id = target_transfer_group_id and amount_cents > 0;
  if not found then raise exception 'Transfer destination leg is not available.'; end if;
  if old_source is distinct from from_account_id or old_destination is distinct from to_account_id then
    update public.transactions set transfer_account_type = case when amount_cents < 0 then source_type else destination_type end
    where telegram_user_id = target_user_id and transfer_group_id = target_transfer_group_id;
  end if;
end;
$$;

create or replace function public.card_statement_payments(target_user_id bigint)
returns table (group_id uuid, account_id bigint, amount_cents bigint)
language sql stable security invoker set search_path = '' as $$
  select t.transfer_group_id, max(t.account_id) filter (where t.amount_cents > 0),
    sum(t.amount_cents) filter (where t.amount_cents > 0)
  from public.transactions t
  left join public.accounts a on a.id = t.account_id and a.telegram_user_id = t.telegram_user_id
  where t.telegram_user_id = target_user_id and t.transfer_group_id is not null
  group by t.transfer_group_id
  having count(*) = 2 and sum(t.amount_cents) = 0
    and count(*) filter (where a.id is not null) = 2
    and count(*) filter (where t.amount_cents < 0 and t.transfer_account_type = 'bank') = 1
    and count(*) filter (where t.amount_cents > 0 and t.transfer_account_type = 'card' and a.account_type = 'card') = 1;
$$;

-- Migration: 20261101120826_card_statement_capture_order.sql
-- Existing insert IDs approximate capture order. Legacy rebaselines performed
-- before this migration have no recorded order and cannot be reconstructed.
create sequence if not exists public.card_statement_capture_order_seq;
grant usage, select on sequence public.card_statement_capture_order_seq to service_role;
alter table public.card_statement_snapshots add column if not exists capture_order bigint;
do $$
declare snapshot_id bigint;
begin
  for snapshot_id in select id from public.card_statement_snapshots where capture_order is null order by id loop
    update public.card_statement_snapshots set capture_order = nextval('public.card_statement_capture_order_seq') where id = snapshot_id;
  end loop;
end $$;
alter table public.card_statement_snapshots alter column capture_order set default nextval('public.card_statement_capture_order_seq');
alter table public.card_statement_snapshots alter column capture_order set not null;

-- A legacy re-entry is a new observation, not an observation at its old ID.
create or replace function public.rebaseline_legacy_card_statement(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language sql volatile security invoker set search_path = '' as $$
  update public.card_statement_snapshots s
  set due_date = target_due_date, original_amount_cents = target_original_cents,
      remaining_amount_cents = target_remaining_cents,
      payment_baseline = public.card_statement_payment_baseline(target_user_id, s.account_id),
      capture_order = nextval('public.card_statement_capture_order_seq')
  where s.telegram_user_id = target_user_id and s.account_id = target_account_id
    and s.closing_date = target_closing_date and s.payment_baseline is null
    and exists (select 1 from public.accounts a where a.id = s.account_id
      and a.telegram_user_id = target_user_id and a.account_type = 'card')
  returning s.id;
$$;

-- Migration: 20261101122206_serialize_card_statement_captures.sql
-- All capture entry points must take the same transaction lock before reading
-- the baseline or assigning an order. Hash collisions only serialize extra cards.
-- READ COMMITTED is required: a VOLATILE PL/pgSQL function's separate SQL
-- commands obtain fresh command snapshots, including after a lock wait. A
-- repeatable-read transaction would retain its older transaction snapshot.
create or replace function public.create_card_statement_snapshot(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language plpgsql volatile security invoker set search_path = '' as $$
declare result_id bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Card statement capture requires READ COMMITTED isolation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('card-statement:' || target_user_id::text || ':' || target_account_id::text, 0));
  insert into public.card_statement_snapshots
    (telegram_user_id, account_id, closing_date, due_date, original_amount_cents, remaining_amount_cents, payment_baseline)
  select target_user_id, a.id, target_closing_date, target_due_date, target_original_cents, target_remaining_cents,
    public.card_statement_payment_baseline(target_user_id, a.id)
  from public.accounts a
  where a.telegram_user_id = target_user_id and a.id = target_account_id and a.account_type = 'card'
  returning id into result_id;
  return result_id;
end;
$$;

create or replace function public.rebaseline_legacy_card_statement(
  target_user_id bigint, target_account_id bigint, target_closing_date date,
  target_due_date date, target_original_cents integer, target_remaining_cents integer
) returns bigint language plpgsql volatile security invoker set search_path = '' as $$
declare result_id bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Card statement capture requires READ COMMITTED isolation';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('card-statement:' || target_user_id::text || ':' || target_account_id::text, 0));
  update public.card_statement_snapshots s
  set due_date = target_due_date, original_amount_cents = target_original_cents,
      remaining_amount_cents = target_remaining_cents,
      payment_baseline = public.card_statement_payment_baseline(target_user_id, s.account_id),
      capture_order = nextval('public.card_statement_capture_order_seq')
  where s.telegram_user_id = target_user_id and s.account_id = target_account_id
    and s.closing_date = target_closing_date and s.payment_baseline is null
    and exists (select 1 from public.accounts a where a.id = s.account_id
      and a.telegram_user_id = target_user_id and a.account_type = 'card')
  returning s.id into result_id;
  return result_id;
end;
$$;

COMMIT;
