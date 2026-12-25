-- Hati — initial schema
-- All money is stored as BIGINT integer centavos (100 centavos = ₱1.00).
-- Row Level Security is enabled on every table.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Home',
  created_at timestamptz not null default now()
);

create table public.allowed_emails (
  email text primary key check (email = lower(email)),
  household_id uuid not null references public.households(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  display_name text null,
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  auth_user_id uuid unique null references auth.users(id) on delete set null,
  email text not null check (email = lower(email)),
  display_name text not null,
  role text not null check (role in ('owner', 'member')),
  avatar_url text null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (household_id, email)
);

create table public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null,
  cutoff_day int null check (cutoff_day between 1 and 31),
  due_day int null check (due_day between 1 and 31),
  created_at timestamptz not null default now(),
  unique (household_id, name)
);

create table public.recurring_templates (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  default_payer_id uuid not null references public.members(id) on delete restrict,
  billing_day int not null default 1 check (billing_day between 1 and 31),
  -- {"mode":"equal"|"exact"|"percent"|"full","shares":[{"member_id":"…","value":50}]}
  default_splits_json jsonb not null,
  default_amount_centavos bigint null check (default_amount_centavos >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.installment_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  principal_centavos bigint not null check (principal_centavos > 0),
  fee_centavos bigint not null default 0 check (fee_centavos >= 0),
  term_months int not null check (term_months in (1, 3, 6, 12)),
  first_cycle_month text not null check (first_cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  paid_by_member_id uuid not null references public.members(id) on delete restrict,
  billing_account_id uuid null references public.billing_accounts(id) on delete set null,
  split_json jsonb not null,
  created_by_member_id uuid null references public.members(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null,
  total_centavos bigint not null check (total_centavos >= 0),
  paid_by_member_id uuid not null references public.members(id) on delete restrict,
  billing_account_id uuid null references public.billing_accounts(id) on delete set null,
  expense_date date not null default current_date,
  cycle_month text not null check (cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  due_date date null,
  category text not null check (category in ('recurring', 'installment', 'one_off')),
  template_id uuid null references public.recurring_templates(id) on delete set null,
  installment_group_id uuid null references public.installment_plans(id) on delete cascade,
  installment_no int null,
  installment_total int null,
  status text not null default 'unpaid' check (status in ('draft', 'unpaid', 'partial', 'paid')),
  notes text null,
  created_by_member_id uuid null references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint draft_or_positive check (status = 'draft' or total_centavos > 0),
  unique (template_id, cycle_month)
);

create table public.expense_splits (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.expenses(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete restrict,
  owed_centavos bigint not null check (owed_centavos >= 0),
  unique (expense_id, member_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  from_member_id uuid not null references public.members(id) on delete restrict,
  to_member_id uuid not null references public.members(id) on delete restrict,
  amount_centavos bigint not null check (amount_centavos > 0),
  cycle_month text not null check (cycle_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  method text not null default 'GCash' check (method in ('GCash', 'Maya', 'Bank Transfer', 'Cash')),
  settled_at timestamptz not null default now(),
  note text null,
  created_by_member_id uuid null references public.members(id) on delete set null,
  constraint different_members check (from_member_id <> to_member_id)
);

create index on public.members (household_id);
create index on public.expenses (household_id, cycle_month);
create index on public.expenses (installment_group_id);
create index on public.expense_splits (expense_id);
create index on public.expense_splits (member_id);
create index on public.settlements (household_id, cycle_month);
create index on public.recurring_templates (household_id);
create index on public.installment_plans (household_id);

-- ---------------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER so RLS policies don't recurse)
-- ---------------------------------------------------------------------------

create or replace function public.current_member_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select id from public.members where auth_user_id = (select auth.uid()) limit 1 $$;

create or replace function public.is_household_member(hid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members
    where household_id = hid and auth_user_id = (select auth.uid())
  )
$$;

create or replace function public.is_household_owner(hid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.members
    where household_id = hid and auth_user_id = (select auth.uid()) and role = 'owner'
  )
$$;

-- Members referenced in a write must belong to the same household.
create or replace function public.member_in_household(mid uuid, hid uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.members where id = mid and household_id = hid) $$;

-- ---------------------------------------------------------------------------
-- Sign-up allowlist + member linking (triggers on auth.users)
-- ---------------------------------------------------------------------------

create or replace function public.enforce_allowed_email()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.email is null or not exists (
    select 1 from public.allowed_emails where email = lower(new.email)
  ) then
    raise exception 'This Google account is not invited to Hati.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.link_member_on_signup()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  invite public.allowed_emails%rowtype;
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  select * into invite from public.allowed_emails where email = lower(new.email);
  if not found then
    return new;
  end if;

  -- Link a pre-created member profile so existing balances appear immediately.
  update public.members
     set auth_user_id = new.id,
         avatar_url = coalesce(avatar_url, meta->>'avatar_url')
   where household_id = invite.household_id
     and email = lower(new.email)
     and auth_user_id is null;

  if not found then
    insert into public.members (household_id, auth_user_id, email, display_name, role, avatar_url)
    values (
      invite.household_id,
      new.id,
      lower(new.email),
      coalesce(invite.display_name, meta->>'full_name', meta->>'name', split_part(new.email, '@', 1)),
      invite.role,
      meta->>'avatar_url'
    )
    on conflict (household_id, email) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists hati_enforce_allowed_email on auth.users;
create trigger hati_enforce_allowed_email
  before insert on auth.users
  for each row execute function public.enforce_allowed_email();

drop trigger if exists hati_link_member_on_signup on auth.users;
create trigger hati_link_member_on_signup
  after insert on auth.users
  for each row execute function public.link_member_on_signup();

-- Inviting an email pre-creates the member profile so expenses can be
-- assigned to them before they ever sign in.
create or replace function public.create_member_for_invite()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.members (household_id, email, display_name, role)
  values (new.household_id, new.email, coalesce(new.display_name, split_part(new.email, '@', 1)), new.role)
  on conflict (household_id, email) do update
    set role = excluded.role;
  return new;
end;
$$;

create trigger hati_create_member_for_invite
  after insert on public.allowed_emails
  for each row execute function public.create_member_for_invite();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.households          enable row level security;
alter table public.allowed_emails      enable row level security;
alter table public.members             enable row level security;
alter table public.billing_accounts    enable row level security;
alter table public.recurring_templates enable row level security;
alter table public.installment_plans   enable row level security;
alter table public.expenses            enable row level security;
alter table public.expense_splits      enable row level security;
alter table public.settlements         enable row level security;

-- households
create policy households_select on public.households for select to authenticated
  using (public.is_household_member(id));
create policy households_update on public.households for update to authenticated
  using (public.is_household_owner(id)) with check (public.is_household_owner(id));

-- allowed_emails (owner only)
create policy allowed_select on public.allowed_emails for select to authenticated
  using (public.is_household_owner(household_id));
create policy allowed_insert on public.allowed_emails for insert to authenticated
  with check (public.is_household_owner(household_id));
create policy allowed_update on public.allowed_emails for update to authenticated
  using (public.is_household_owner(household_id)) with check (public.is_household_owner(household_id));
create policy allowed_delete on public.allowed_emails for delete to authenticated
  using (public.is_household_owner(household_id));

-- members
create policy members_select on public.members for select to authenticated
  using (public.is_household_member(household_id));
create policy members_update on public.members for update to authenticated
  using (public.is_household_owner(household_id) or auth_user_id = (select auth.uid()))
  with check (public.is_household_owner(household_id) or auth_user_id = (select auth.uid()));
create policy members_delete on public.members for delete to authenticated
  using (public.is_household_owner(household_id) and auth_user_id is distinct from (select auth.uid()));

-- billing accounts & templates: everyone reads, owner writes
create policy ba_select on public.billing_accounts for select to authenticated
  using (public.is_household_member(household_id));
create policy ba_write on public.billing_accounts for all to authenticated
  using (public.is_household_owner(household_id)) with check (public.is_household_owner(household_id));

create policy rt_select on public.recurring_templates for select to authenticated
  using (public.is_household_member(household_id));
create policy rt_write on public.recurring_templates for all to authenticated
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id)
              and public.member_in_household(default_payer_id, household_id));

-- installment plans
create policy ip_select on public.installment_plans for select to authenticated
  using (public.is_household_member(household_id));
create policy ip_insert on public.installment_plans for insert to authenticated
  with check (public.is_household_member(household_id)
              and public.member_in_household(paid_by_member_id, household_id));
create policy ip_delete on public.installment_plans for delete to authenticated
  using (public.is_household_owner(household_id) or created_by_member_id = public.current_member_id());

-- expenses: members read & add; creator or owner edits/deletes
create policy exp_select on public.expenses for select to authenticated
  using (public.is_household_member(household_id));
create policy exp_insert on public.expenses for insert to authenticated
  with check (public.is_household_member(household_id)
              and public.member_in_household(paid_by_member_id, household_id));
create policy exp_update on public.expenses for update to authenticated
  using (public.is_household_member(household_id)
         and (public.is_household_owner(household_id)
              or created_by_member_id = public.current_member_id()
              or paid_by_member_id = public.current_member_id()))
  with check (public.is_household_member(household_id)
              and public.member_in_household(paid_by_member_id, household_id));
create policy exp_delete on public.expenses for delete to authenticated
  using (public.is_household_owner(household_id) or created_by_member_id = public.current_member_id());

-- expense splits follow their parent expense
create policy es_select on public.expense_splits for select to authenticated
  using (exists (select 1 from public.expenses e
                 where e.id = expense_id and public.is_household_member(e.household_id)));
create policy es_write on public.expense_splits for all to authenticated
  using (exists (select 1 from public.expenses e
                 where e.id = expense_id and public.is_household_member(e.household_id)))
  with check (exists (select 1 from public.expenses e
                      where e.id = expense_id
                        and public.is_household_member(e.household_id)
                        and public.member_in_household(member_id, e.household_id)));

-- settlements: members read; you can log a payment you made or received (owner can log any)
create policy st_select on public.settlements for select to authenticated
  using (public.is_household_member(household_id));
create policy st_insert on public.settlements for insert to authenticated
  with check (public.is_household_member(household_id)
              and public.member_in_household(from_member_id, household_id)
              and public.member_in_household(to_member_id, household_id)
              and (public.is_household_owner(household_id)
                   or public.current_member_id() in (from_member_id, to_member_id)));
create policy st_delete on public.settlements for delete to authenticated
  using (public.is_household_owner(household_id) or created_by_member_id = public.current_member_id());

-- ---------------------------------------------------------------------------
-- Transactional writes (SECURITY INVOKER — RLS still applies)
-- ---------------------------------------------------------------------------

-- Insert one or more expenses with their splits atomically.
-- p_items: [{ "expense": {...expense columns}, "splits": [{"member_id": "…", "owed_centavos": 123}] }]
create or replace function public.insert_expenses(p_items jsonb)
returns setof uuid language plpgsql security invoker set search_path = ''
as $$
declare
  item jsonb;
  e jsonb;
  new_id uuid;
  split_sum bigint;
begin
  for item in select * from jsonb_array_elements(p_items) loop
    e := item->'expense';
    select coalesce(sum((s->>'owed_centavos')::bigint), 0) into split_sum
      from jsonb_array_elements(item->'splits') s;

    if (e->>'status') is distinct from 'draft' and split_sum <> (e->>'total_centavos')::bigint then
      raise exception 'Splits (%) must add up to the total (%).', split_sum, e->>'total_centavos';
    end if;

    insert into public.expenses (
      household_id, title, total_centavos, paid_by_member_id, billing_account_id,
      expense_date, cycle_month, due_date, category, template_id,
      installment_group_id, installment_no, installment_total, status, notes, created_by_member_id
    ) values (
      (e->>'household_id')::uuid, e->>'title', (e->>'total_centavos')::bigint,
      (e->>'paid_by_member_id')::uuid, nullif(e->>'billing_account_id', '')::uuid,
      coalesce((e->>'expense_date')::date, current_date), e->>'cycle_month', (e->>'due_date')::date,
      e->>'category', nullif(e->>'template_id', '')::uuid,
      nullif(e->>'installment_group_id', '')::uuid, (e->>'installment_no')::int,
      (e->>'installment_total')::int, coalesce(e->>'status', 'unpaid'), e->>'notes',
      public.current_member_id()
    ) returning id into new_id;

    insert into public.expense_splits (expense_id, member_id, owed_centavos)
    select new_id, (s->>'member_id')::uuid, (s->>'owed_centavos')::bigint
      from jsonb_array_elements(item->'splits') s;

    return next new_id;
  end loop;
end;
$$;

-- Replace an expense's amount and splits atomically (used to fill in drafts).
create or replace function public.update_expense_amount(p_expense_id uuid, p_total bigint, p_splits jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  split_sum bigint;
begin
  select coalesce(sum((s->>'owed_centavos')::bigint), 0) into split_sum
    from jsonb_array_elements(p_splits) s;
  if split_sum <> p_total then
    raise exception 'Splits (%) must add up to the total (%).', split_sum, p_total;
  end if;

  update public.expenses
     set total_centavos = p_total,
         status = case when status = 'draft' then 'unpaid' else status end
   where id = p_expense_id;
  if not found then
    raise exception 'Expense not found or not editable.';
  end if;

  delete from public.expense_splits where expense_id = p_expense_id;
  insert into public.expense_splits (expense_id, member_id, owed_centavos)
  select p_expense_id, (s->>'member_id')::uuid, (s->>'owed_centavos')::bigint
    from jsonb_array_elements(p_splits) s;
end;
$$;

-- Lightweight query used by the keepalive cron.
create or replace function public.keepalive()
returns timestamptz language sql stable security invoker set search_path = ''
as $$ select now() $$;

grant usage on schema public to anon, authenticated;
grant select, update on public.households to authenticated;
grant select, insert, update, delete on
  public.allowed_emails,
  public.members,
  public.billing_accounts,
  public.recurring_templates,
  public.installment_plans,
  public.expenses,
  public.expense_splits,
  public.settlements
  to authenticated;
grant execute on function
  public.current_member_id(),
  public.is_household_member(uuid),
  public.is_household_owner(uuid),
  public.member_in_household(uuid, uuid),
  public.insert_expenses(jsonb),
  public.update_expense_amount(uuid, bigint, jsonb)
  to authenticated;
grant execute on function public.keepalive() to anon, authenticated;
revoke execute on function public.enforce_allowed_email() from public, anon, authenticated;
revoke execute on function public.link_member_on_signup() from public, anon, authenticated;
revoke execute on function public.create_member_for_invite() from public, anon, authenticated;
