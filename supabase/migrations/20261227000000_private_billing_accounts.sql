-- Hati — Scope billing_accounts per member so each member only sees and manages
-- their own billing cycles in Settings, while still allowing read access to a
-- cycle name/due day when participating in a shared installment linked to it.

alter table public.billing_accounts
  add column if not exists owner_member_id uuid null references public.members(id) on delete cascade;

-- 1) Backfill by matching member display_name prefix (e.g. "Mark's SPayLater" -> Mark)
update public.billing_accounts ba
set owner_member_id = m.id
from public.members m
where ba.owner_member_id is null
  and m.household_id = ba.household_id
  and lower(ba.name) like lower(m.display_name) || '%';

-- 2) Backfill any remaining accounts from linked installment plans' payer
update public.billing_accounts ba
set owner_member_id = (
  select ip.paid_by_member_id
  from public.installment_plans ip
  where ip.billing_account_id = ba.id
  order by ip.created_at desc
  limit 1
)
where ba.owner_member_id is null;

-- 3) Fallback any still-unowned legacy rows to the household owner
update public.billing_accounts ba
set owner_member_id = (
  select m.id
  from public.members m
  where m.household_id = ba.household_id
    and m.role = 'owner'
  order by m.sort_order, m.created_at
  limit 1
)
where ba.owner_member_id is null;

create index if not exists billing_accounts_owner_idx
  on public.billing_accounts (household_id, owner_member_id);

-- Helper: can the current member view this billing account?
-- True if they own it OR if they participate in any expense/installment linked to it.
create or replace function public.can_view_billing_account(ba_id uuid, ba_owner_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select
    ba_owner_id is null
    or ba_owner_id = public.current_member_id()
    or exists (
      select 1
      from public.expenses e
      where e.billing_account_id = ba_id
        and (
          e.paid_by_member_id = public.current_member_id()
          or e.created_by_member_id = public.current_member_id()
          or exists (
            select 1
            from public.expense_splits es
            where es.expense_id = e.id
              and es.member_id = public.current_member_id()
          )
        )
    )
$$;

grant execute on function public.can_view_billing_account(uuid, uuid) to authenticated;

drop policy if exists ba_select on public.billing_accounts;
drop policy if exists ba_write on public.billing_accounts;
drop policy if exists ba_insert on public.billing_accounts;
drop policy if exists ba_update on public.billing_accounts;
drop policy if exists ba_delete on public.billing_accounts;

create policy ba_select on public.billing_accounts for select to authenticated
  using (
    public.is_household_member(household_id)
    and public.can_view_billing_account(id, owner_member_id)
  );

create policy ba_insert on public.billing_accounts for insert to authenticated
  with check (
    public.is_household_member(household_id)
    and owner_member_id = public.current_member_id()
  );

create policy ba_update on public.billing_accounts for update to authenticated
  using (
    public.is_household_member(household_id)
    and owner_member_id = public.current_member_id()
  )
  with check (
    public.is_household_member(household_id)
    and owner_member_id = public.current_member_id()
  );

create policy ba_delete on public.billing_accounts for delete to authenticated
  using (
    public.is_household_member(household_id)
    and owner_member_id = public.current_member_id()
  );
