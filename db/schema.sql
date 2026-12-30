-- Telexpense PostgreSQL schema for Railway Postgres (vanilla Postgres 15+).
-- Safe to re-run idempotently.

create or replace function public.normalize_identity(value text)
returns text
language sql
immutable
strict
parallel safe
set search_path = public
as $$
  select lower(regexp_replace(btrim(value), '\s+', ' ', 'g'))
$$;

create table if not exists public.users (
  telegram_user_id bigint primary key,
  first_name text,
  username text,
  created_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  account_key text not null,
  name text not null,
  institution text,
  account_type text not null default 'bank' check (account_type in ('cash', 'bank', 'card', 'investment', 'loan', 'other')),
  opening_balance_cents integer not null default 0,
  color text not null default '#60a5fa',
  icon text not null default 'Wallet',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (telegram_user_id, account_key),
  constraint accounts_liability_opening_balance_check check (
    (account_type in ('loan', 'card') and opening_balance_cents <= 0)
    or (account_type not in ('loan', 'card') and opening_balance_cents >= 0)
  )
);

create table if not exists public.categories (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  source_key text not null,
  source_name text not null,
  name text not null,
  budget_group text not null default 'Needs' check (budget_group in ('Needs', 'Wants', 'Savings')),
  color text not null default '#4ade80',
  icon text not null default 'Wallet',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (telegram_user_id, source_key)
);

create table if not exists public.subcategories (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  category_id bigint not null references public.categories(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (telegram_user_id, category_id, name)
);

create table if not exists public.recurring_rules (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  name text not null,
  rule_type text not null check (rule_type in ('subscription', 'account_transfer', 'investment_transfer', 'loan_payment')),
  amount_cents integer not null,
  category text,
  category_id bigint references public.categories(id) on delete set null,
  subcategory_id bigint references public.subcategories(id) on delete set null,
  from_account_id bigint not null references public.accounts(id) on delete cascade,
  to_account_id bigint references public.accounts(id) on delete set null,
  day_of_month integer not null default 1 check (day_of_month between 1 and 31),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.recurring_rule_runs (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  recurring_rule_id bigint not null references public.recurring_rules(id) on delete cascade,
  month text not null,
  transfer_group_id uuid,
  created_at timestamptz not null default now(),
  unique (telegram_user_id, recurring_rule_id, month)
);

create table if not exists public.transactions (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  kind text not null check (kind in ('expense', 'income', 'investment', 'transfer')),
  category text,
  category_id bigint references public.categories(id) on delete set null,
  subcategory_id bigint references public.subcategories(id) on delete set null,
  account_id bigint references public.accounts(id) on delete set null,
  transfer_group_id uuid,
  transfer_account_type text,
  savings_allocation boolean not null default false,
  recurring_rule_id bigint references public.recurring_rules(id) on delete set null,
  description text not null,
  amount_cents integer not null,
  occurred_on date not null default current_date,
  created_at timestamptz not null default now(),
  constraint transactions_category_required_unless_transfer check (category is not null or transfer_group_id is not null)
);

alter table public.transactions
  add column if not exists transfer_account_type text;

create table if not exists public.portfolio_snapshots (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  account_id bigint not null references public.accounts(id) on delete cascade,
  month text not null,
  portfolio_value_cents integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (telegram_user_id, account_id, month)
);

create table if not exists public.budgets (
  id bigint primary key generated always as identity,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  category text not null,
  subcategory_id bigint references public.subcategories(id) on delete cascade,
  month text not null,
  amount_cents integer not null
);

create table if not exists public.pending_transaction_captures (
  token text primary key,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  kind text not null default 'expense' check (kind in ('expense', 'income', 'investment')),
  description text not null,
  amount_cents integer not null,
  account_id bigint references public.accounts(id) on delete set null,
  category_id bigint references public.categories(id) on delete cascade,
  subcategory_id bigint references public.subcategories(id) on delete cascade,
  version integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.pending_transaction_captures
  add column if not exists version integer not null default 0;

create unique index if not exists accounts_id_telegram_user_id_idx
  on public.accounts (id, telegram_user_id);

create sequence if not exists public.card_statement_capture_order_seq;

create table if not exists public.card_statement_snapshots (
  id bigint generated always as identity primary key,
  telegram_user_id bigint not null references public.users(telegram_user_id) on delete cascade,
  account_id bigint not null,
  closing_date date not null,
  due_date date not null,
  original_amount_cents integer not null check (original_amount_cents >= 0),
  remaining_amount_cents integer not null check (remaining_amount_cents >= 0 and remaining_amount_cents <= original_amount_cents),
  payment_baseline jsonb,
  capture_order bigint not null default nextval('public.card_statement_capture_order_seq'),
  created_at timestamptz not null default now(),
  foreign key (account_id, telegram_user_id) references public.accounts(id, telegram_user_id) on delete cascade,
  unique (account_id, closing_date)
);

-- Indexes
create unique index if not exists accounts_user_canonical_key_uidx
  on public.accounts (telegram_user_id, public.normalize_identity(account_key));

create unique index if not exists categories_user_canonical_name_uidx
  on public.categories (telegram_user_id, public.normalize_identity(source_name));

create unique index if not exists categories_user_canonical_key_uidx
  on public.categories (telegram_user_id, public.normalize_identity(source_key));

create unique index if not exists subcategories_user_canonical_name_uidx
  on public.subcategories (telegram_user_id, category_id, public.normalize_identity(name));

create unique index if not exists budgets_user_category_month_uidx
  on public.budgets (telegram_user_id, category, month)
  where subcategory_id is null;

create unique index if not exists budgets_user_subcategory_month_uidx
  on public.budgets (telegram_user_id, subcategory_id, month)
  where subcategory_id is not null;

create index if not exists budgets_user_month_idx
  on public.budgets (telegram_user_id, month);

create index if not exists budgets_user_subcategory_idx
  on public.budgets (telegram_user_id, subcategory_id)
  where subcategory_id is not null;

create index if not exists accounts_user_idx
  on public.accounts (telegram_user_id, account_key);

create index if not exists categories_user_idx
  on public.categories (telegram_user_id, source_key);

create index if not exists subcategories_user_category_idx
  on public.subcategories (telegram_user_id, category_id);

create index if not exists transactions_user_month_idx
  on public.transactions (telegram_user_id, occurred_on desc, id desc);

create index if not exists transactions_user_account_idx
  on public.transactions (telegram_user_id, account_id);

create index if not exists transactions_user_transfer_group_idx
  on public.transactions (telegram_user_id, transfer_group_id);

create index if not exists transactions_user_recurring_idx
  on public.transactions (telegram_user_id, recurring_rule_id);

create index if not exists transactions_user_category_date_idx
  on public.transactions (telegram_user_id, category_id, occurred_on desc, id desc);

create index if not exists transactions_user_subcategory_date_idx
  on public.transactions (telegram_user_id, subcategory_id, occurred_on desc, id desc);

create index if not exists portfolio_snapshots_user_month_idx
  on public.portfolio_snapshots (telegram_user_id, month);

create index if not exists recurring_rules_user_idx
  on public.recurring_rules (telegram_user_id, active);

create index if not exists recurring_rule_runs_user_month_idx
  on public.recurring_rule_runs (telegram_user_id, month);

create index if not exists pending_transaction_captures_user_expiry_idx
  on public.pending_transaction_captures (telegram_user_id, expires_at);

-- Seed trigger for new users
create or replace function public.seed_user_transaction_identities()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.categories (telegram_user_id, source_key, source_name, name, budget_group, color, icon)
  values
    (new.telegram_user_id, 'food', 'food', 'Food', 'Needs', '#fb923c', 'ShoppingCart'),
    (new.telegram_user_id, 'transport', 'transport', 'Transport', 'Needs', '#a78bfa', 'Car'),
    (new.telegram_user_id, 'salary', 'salary', 'Salary', 'Savings', '#4ade80', 'Briefcase')
  on conflict do nothing;
  insert into public.accounts (telegram_user_id, account_key, name, account_type, color, icon)
  values (new.telegram_user_id, 'debit card', 'Debit Card', 'bank', '#60a5fa', 'Wallet')
  on conflict do nothing;
  return new;
end
$$;

drop trigger if exists seed_user_transaction_identities on public.users;
create trigger seed_user_transaction_identities
after insert on public.users
for each row execute function public.seed_user_transaction_identities();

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

create or replace function public.capture_transfer_account_type()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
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
create trigger capture_transfer_account_type
before insert or update on public.transactions
for each row execute function public.capture_transfer_account_type();

-- Atomic domain functions
create or replace function public.update_transfer_group(
  target_user_id bigint,
  target_transfer_group_id uuid,
  from_account_id bigint,
  to_account_id bigint,
  transfer_description text,
  transfer_amount_cents integer,
  transfer_occurred_on date,
  transfer_savings_allocation boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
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

create or replace function public.delete_transfer_group(
  target_user_id bigint,
  target_transfer_group_id uuid
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if (
    select count(*) <> 2
    from public.transactions
    where telegram_user_id = target_user_id
      and transfer_group_id = target_transfer_group_id
  ) then
    raise exception 'Transfer group is not available.';
  end if;

  delete from public.transactions
  where telegram_user_id = target_user_id
    and transfer_group_id = target_transfer_group_id;
end;
$$;

drop function if exists public.consume_pending_transaction_capture(bigint, text, bigint, bigint, bigint);

create or replace function public.consume_pending_transaction_capture(
  p_telegram_user_id bigint,
  p_token text,
  p_account_id bigint,
  p_expected_category_id bigint,
  p_expected_subcategory_id bigint,
  p_expected_version integer
)
returns bigint
language plpgsql
set search_path = public
as $$
declare
  capture public.pending_transaction_captures%rowtype;
  category_source_name text;
  account_name text;
  transaction_id bigint;
begin
  select * into capture
    from public.pending_transaction_captures
   where telegram_user_id = p_telegram_user_id and token = p_token and expires_at > now()
   for update;
  if not found then return null; end if;
  if capture.version is distinct from p_expected_version then
    return null;
  end if;

  select c.source_name into category_source_name
    from public.categories c
   where c.id = p_expected_category_id and c.telegram_user_id = p_telegram_user_id
     and c.active
     and (p_expected_subcategory_id is null or exists (
       select 1 from public.subcategories s
        where s.id = p_expected_subcategory_id
          and s.category_id = c.id
          and s.telegram_user_id = p_telegram_user_id
     ));
  select a.name into account_name
    from public.accounts a
   where a.id = p_account_id and a.telegram_user_id = p_telegram_user_id and a.active;
  if category_source_name is null or account_name is null then
    raise exception 'Pending transaction selection is not available';
  end if;

  delete from public.pending_transaction_captures
   where telegram_user_id = p_telegram_user_id and token = p_token;
  insert into public.transactions (
    telegram_user_id, kind, category, category_id, subcategory_id, account_id,
    description, amount_cents
  ) values (
    p_telegram_user_id, capture.kind, category_source_name, p_expected_category_id,
    p_expected_subcategory_id, p_account_id, capture.description,
    capture.amount_cents
  ) returning id into transaction_id;
  return transaction_id;
end;
$$;

create or replace function public.set_budget(
  p_telegram_user_id bigint,
  p_category text,
  p_month text,
  p_amount_cents integer,
  p_subcategory_id bigint default null
)
returns void
language plpgsql
volatile
security invoker
set search_path = public
as $$
begin
  if p_subcategory_id is null then
    insert into public.budgets (
      telegram_user_id, category, month, amount_cents, subcategory_id
    )
    values (
      p_telegram_user_id, p_category, p_month, p_amount_cents, null
    )
    on conflict (telegram_user_id, category, month) where subcategory_id is null
    do update set amount_cents = excluded.amount_cents;
  else
    insert into public.budgets (
      telegram_user_id, category, month, amount_cents, subcategory_id
    )
    values (
      p_telegram_user_id, p_category, p_month, p_amount_cents, p_subcategory_id
    )
    on conflict (telegram_user_id, subcategory_id, month) where subcategory_id is not null
    do update set amount_cents = excluded.amount_cents;
  end if;
end;
$$;

create or replace function public.materialize_recurring_transactions(
  target_month text,
  batch_size integer default 100
)
returns table(users_processed bigint, rules_materialized bigint)
language plpgsql volatile security invoker set search_path = public
as $$
begin
  -- Both entry points claim rules for the same month. Wait before executing
  -- the candidate query so it starts with a fresh view of committed claims.
  perform pg_advisory_xact_lock(197849, hashtext(target_month));
  return query
  with candidates as (
    select r.*,
           (
             substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 1, 8) || '-' ||
             substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 9, 4) || '-' ||
             substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 13, 4) || '-' ||
             substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 17, 4) || '-' ||
             substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 21, 12)
           )::uuid as run_group_id
    from public.recurring_rules r
    where r.active
      and target_month ~ '^\d{4}-(0[1-9]|1[0-2])$'
      and batch_size between 1 and 500
      and (
        target_month || '-' ||
        lpad(least(r.day_of_month, extract(day from (
          (target_month || '-01')::date + interval '1 month - 1 day'
        )))::integer::text, 2, '0')
      )::date <= current_date
      and (r.rule_type = 'subscription' or r.to_account_id is not null)
      and (r.rule_type = 'account_transfer' or exists (
        select 1
        from public.categories c
        left join public.subcategories s on s.id = r.subcategory_id
          and s.telegram_user_id = r.telegram_user_id
          and s.category_id = c.id
        where c.id = r.category_id
          and c.telegram_user_id = r.telegram_user_id
          and c.active
          and (r.subcategory_id is null or s.id is not null)
      ))
      and not exists (
        select 1 from public.recurring_rule_runs existing
        where existing.telegram_user_id = r.telegram_user_id
          and existing.recurring_rule_id = r.id
          and existing.month = target_month
      )
    order by r.telegram_user_id, r.id
    limit batch_size
  ),
  claimed as (
    insert into public.recurring_rule_runs (
      telegram_user_id, recurring_rule_id, month, transfer_group_id
    )
    select telegram_user_id, id, target_month,
           case when rule_type = 'subscription' then null else run_group_id end
    from candidates
    on conflict (telegram_user_id, recurring_rule_id, month) do nothing
    returning telegram_user_id, recurring_rule_id, transfer_group_id
  ),
  claimed_rules as (
    select r.*, c.transfer_group_id, category.source_name as resolved_category,
           case when r.subcategory_id is null then null else subcategory.id end as resolved_subcategory_id
    from claimed c
    join public.recurring_rules r
      on r.telegram_user_id = c.telegram_user_id and r.id = c.recurring_rule_id
    left join public.categories category
      on category.id = r.category_id and category.telegram_user_id = r.telegram_user_id
    left join public.subcategories subcategory
      on subcategory.id = r.subcategory_id
      and subcategory.telegram_user_id = r.telegram_user_id
      and subcategory.category_id = r.category_id
  ),
  inserted_transactions as (
    insert into public.transactions (
      telegram_user_id, kind, category, category_id, subcategory_id, account_id,
      transfer_group_id, recurring_rule_id, description, amount_cents, occurred_on
    )
    select r.telegram_user_id,
           case
             when leg.destination then
               case when r.rule_type = 'investment_transfer' then 'investment' else 'transfer' end
             when r.rule_type = 'investment_transfer' then 'transfer'
             when r.rule_type in ('subscription', 'loan_payment') then 'expense'
             else 'transfer'
           end,
           case when r.rule_type = 'account_transfer' then null else r.resolved_category end,
           case when r.rule_type = 'account_transfer' then null else r.category_id end,
           case when r.rule_type = 'account_transfer' then null else r.resolved_subcategory_id end,
           case when leg.destination then r.to_account_id else r.from_account_id end,
           case when r.rule_type = 'subscription' then null else r.transfer_group_id end,
           r.id,
           r.name,
           case when leg.destination then abs(r.amount_cents) else -abs(r.amount_cents) end,
           (
             target_month || '-' ||
             lpad(least(r.day_of_month, extract(day from (
               (target_month || '-01')::date + interval '1 month - 1 day'
             )))::integer::text, 2, '0')
           )::date
    from claimed_rules r
    cross join lateral (values (false), (true)) as leg(destination)
    where not leg.destination or (r.rule_type <> 'subscription' and r.to_account_id is not null)
    returning recurring_rule_id
  )
  select count(distinct telegram_user_id)::bigint, count(*)::bigint from claimed;
end;
$$;

create or replace function public.materialize_recurring_transactions_for_user(
  target_telegram_user_id bigint,
  target_month text,
  batch_size integer default 100
)
returns table(users_processed bigint, rules_materialized bigint)
language plpgsql volatile security invoker set search_path = public
as $$
begin
  -- Same lock as the global entry point.
  perform pg_advisory_xact_lock(197849, hashtext(target_month));
  return query
  with candidates as (
    select r.*,
           (substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 1, 8) || '-' ||
            substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 9, 4) || '-' ||
            substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 13, 4) || '-' ||
            substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 17, 4) || '-' ||
            substr(md5(r.telegram_user_id::text || ':' || r.id::text || ':' || target_month), 21, 12))::uuid as run_group_id
    from public.recurring_rules r
    where r.telegram_user_id = target_telegram_user_id
      and r.active
      and target_month ~ '^\d{4}-(0[1-9]|1[0-2])$'
      and batch_size between 1 and 500
      and (target_month || '-' || lpad(least(r.day_of_month, extract(day from ((target_month || '-01')::date + interval '1 month - 1 day')))::integer::text, 2, '0'))::date <= current_date
      and (r.rule_type = 'subscription' or r.to_account_id is not null)
      and (r.rule_type = 'account_transfer' or exists (
        select 1
        from public.categories c
        left join public.subcategories s on s.id = r.subcategory_id
          and s.telegram_user_id = r.telegram_user_id
          and s.category_id = c.id
        where c.id = r.category_id
          and c.telegram_user_id = r.telegram_user_id
          and c.active
          and (r.subcategory_id is null or s.id is not null)
      ))
      and not exists (
        select 1 from public.recurring_rule_runs x
        where x.telegram_user_id = r.telegram_user_id
          and x.recurring_rule_id = r.id
          and x.month = target_month
      )
    order by r.id
    limit batch_size
  ), claimed as (
    insert into public.recurring_rule_runs (telegram_user_id, recurring_rule_id, month, transfer_group_id)
    select telegram_user_id, id, target_month,
           case when rule_type = 'subscription' then null else run_group_id end
    from candidates
    on conflict (telegram_user_id, recurring_rule_id, month) do nothing
    returning telegram_user_id, recurring_rule_id, transfer_group_id
  ), claimed_rules as (
    select r.*, c.transfer_group_id, category.source_name as resolved_category,
           case when r.subcategory_id is null then null else subcategory.id end as resolved_subcategory_id
    from claimed c
    join public.recurring_rules r on r.telegram_user_id = c.telegram_user_id and r.id = c.recurring_rule_id
    left join public.categories category on category.id = r.category_id and category.telegram_user_id = r.telegram_user_id
    left join public.subcategories subcategory on subcategory.id = r.subcategory_id
      and subcategory.telegram_user_id = r.telegram_user_id
      and subcategory.category_id = r.category_id
  ), inserted_transactions as (
    insert into public.transactions (
      telegram_user_id, kind, category, category_id, subcategory_id, account_id,
      transfer_group_id, recurring_rule_id, description, amount_cents, occurred_on
    )
    select r.telegram_user_id,
           case when leg.destination and r.rule_type = 'investment_transfer' then 'investment'
                when leg.destination then 'transfer'
                when r.rule_type in ('subscription', 'loan_payment') then 'expense'
                else 'transfer' end,
           case when r.rule_type = 'account_transfer' then null else r.resolved_category end,
           case when r.rule_type = 'account_transfer' then null else r.category_id end,
           case when r.rule_type = 'account_transfer' then null else r.resolved_subcategory_id end,
           case when leg.destination then r.to_account_id else r.from_account_id end,
           case when r.rule_type = 'subscription' then null else r.transfer_group_id end,
           r.id, r.name,
           case when leg.destination then abs(r.amount_cents) else -abs(r.amount_cents) end,
           (target_month || '-' || lpad(least(r.day_of_month, extract(day from ((target_month || '-01')::date + interval '1 month - 1 day')))::integer::text, 2, '0'))::date
    from claimed_rules r
    cross join lateral (values (false), (true)) as leg(destination)
    where not leg.destination or (r.rule_type <> 'subscription' and r.to_account_id is not null)
    returning recurring_rule_id
  )
  select count(distinct telegram_user_id)::bigint, count(*)::bigint from claimed;
end;
$$;

create or replace function public.account_transaction_balances(target_user_id bigint)
returns table(account_id bigint, balance_cents bigint)
language sql stable security invoker set search_path = public
as $$
  select t.account_id, coalesce(sum(t.amount_cents), 0)::bigint
  from public.transactions t
  where t.telegram_user_id = target_user_id and t.account_id is not null
  group by t.account_id
$$;

create or replace function public.investment_contribution_totals(
  target_user_id bigint,
  account_cutoffs jsonb
)
returns table(account_id bigint, total_cents bigint, month_cents bigint)
language sql stable security invoker set search_path = public
as $$
  with cutoffs as (
    select key::bigint as account_id, value::text as cutoff_month
    from jsonb_each_text(account_cutoffs)
    where key ~ '^[0-9]+$'
      and value ~ '^\d{4}-(0[1-9]|1[0-2])$'
  )
  select
    t.account_id,
    coalesce(sum(t.amount_cents), 0)::bigint as total_cents,
    coalesce(sum(t.amount_cents) filter (
      where t.occurred_on >= (c.cutoff_month || '-01')::date
    ), 0)::bigint as month_cents
  from cutoffs c
  join public.transactions t
    on t.account_id = c.account_id
   and t.telegram_user_id = target_user_id
   and t.kind in ('investment', 'transfer')
   and t.amount_cents > 0
   and t.occurred_on < ((c.cutoff_month || '-01')::date + interval '1 month')
  group by t.account_id
$$;

-- Card statement snapshot functions
create or replace function public.card_statement_payments(target_user_id bigint)
returns table (group_id uuid, account_id bigint, amount_cents bigint)
language sql stable security invoker set search_path = ''
as $$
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

create or replace function public.card_statement_payment_baseline(target_user_id bigint, target_account_id bigint)
returns jsonb
language sql stable security invoker set search_path = ''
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
)
returns bigint
language plpgsql volatile security invoker set search_path = ''
as $$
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
)
returns bigint
language plpgsql volatile security invoker set search_path = ''
as $$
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

create or replace function public.read_card_statement_inputs(target_user_id bigint)
returns jsonb
language sql stable security invoker set search_path = ''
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

create or replace function public.delete_unused_subcategory(p_user_id bigint, p_subcategory_id bigint)
returns text
language plpgsql
set search_path = public
as $$
begin
  perform 1 from public.subcategories
    where id = p_subcategory_id and telegram_user_id = p_user_id for update;
  if not found then return 'not_found'; end if;

  if exists (select 1 from public.transactions where subcategory_id = p_subcategory_id)
    or exists (select 1 from public.recurring_rules where subcategory_id = p_subcategory_id)
    or exists (select 1 from public.budgets where subcategory_id = p_subcategory_id)
    or exists (select 1 from public.pending_transaction_captures where subcategory_id = p_subcategory_id)
  then return 'in_use'; end if;

  delete from public.subcategories where id = p_subcategory_id and telegram_user_id = p_user_id;
  return 'deleted';
end;
$$;
