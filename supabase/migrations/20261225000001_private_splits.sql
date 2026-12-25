-- Hati — Participant-only privacy for expenses, installments, and settlements.
-- Run this in Supabase SQL Editor. After running:
--   • Expenses & splits are visible ONLY to the payer, creator, or split participants.
--   • Installment plans are visible ONLY to the payer, creator, or split participants.
--   • Settlements are visible ONLY to the sender, recipient, or creator.
-- Even the household owner cannot see private splits between other family members.

-- Helper for checking split participation without querying `expenses` (safe during INSERT ... RETURNING).
create or replace function public.is_expense_participant(eid uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (
    select 1 from public.expense_splits
    where expense_id = eid
      and member_id = public.current_member_id()
  )
$$;

-- VOLATILE (not STABLE) so it sees rows inserted earlier in the same transaction (e.g. inside insert_expenses).
create or replace function public.can_view_expense(eid uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.expenses e
    where e.id = eid
      and public.is_household_member(e.household_id)
      and (
        e.paid_by_member_id = public.current_member_id()
        or e.created_by_member_id = public.current_member_id()
        or (e.status = 'draft' and e.template_id is not null)
        or exists (
          select 1 from public.expense_splits s
          where s.expense_id = e.id
            and s.member_id = public.current_member_id()
        )
      )
  )
$$;

create or replace function public.is_installment_participant(pid uuid)
returns boolean language sql volatile security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.expenses e
    join public.expense_splits s on s.expense_id = e.id
    where e.installment_group_id = pid
      and s.member_id = public.current_member_id()
  )
$$;

grant execute on function
  public.is_expense_participant(uuid),
  public.can_view_expense(uuid),
  public.is_installment_participant(uuid)
  to authenticated;

-- Expenses: participant-only read (inline column checks so INSERT ... RETURNING always works)
drop policy if exists exp_select on public.expenses;
create policy exp_select on public.expenses for select to authenticated
  using (
    public.is_household_member(household_id)
    and (
      paid_by_member_id = public.current_member_id()
      or created_by_member_id = public.current_member_id()
      or (status = 'draft' and template_id is not null)
      or public.is_expense_participant(id)
    )
  );

drop policy if exists exp_update on public.expenses;
create policy exp_update on public.expenses for update to authenticated
  using (
    public.is_household_member(household_id)
    and (
      created_by_member_id = public.current_member_id()
      or paid_by_member_id = public.current_member_id()
      or status = 'draft'
    )
  )
  with check (
    public.is_household_member(household_id)
    and public.member_in_household(paid_by_member_id, household_id)
  );

drop policy if exists exp_delete on public.expenses;
create policy exp_delete on public.expenses for delete to authenticated
  using (
    public.is_household_member(household_id)
    and (created_by_member_id = public.current_member_id() or paid_by_member_id = public.current_member_id())
  );

-- Expense splits: follow parent expense visibility
drop policy if exists es_select on public.expense_splits;
create policy es_select on public.expense_splits for select to authenticated
  using (public.can_view_expense(expense_id));

drop policy if exists es_write on public.expense_splits;
create policy es_write on public.expense_splits for all to authenticated
  using (public.can_view_expense(expense_id))
  with check (
    public.can_view_expense(expense_id)
    and exists (
      select 1 from public.expenses e
      where e.id = expense_id
        and public.member_in_household(member_id, e.household_id)
    )
  );

-- Installment plans: participant-only read (inline column checks so INSERT ... RETURNING always works)
drop policy if exists ip_select on public.installment_plans;
create policy ip_select on public.installment_plans for select to authenticated
  using (
    public.is_household_member(household_id)
    and (
      paid_by_member_id = public.current_member_id()
      or created_by_member_id = public.current_member_id()
      or public.is_installment_participant(id)
    )
  );

drop policy if exists ip_delete on public.installment_plans;
create policy ip_delete on public.installment_plans for delete to authenticated
  using (
    public.is_household_member(household_id)
    and (created_by_member_id = public.current_member_id() or paid_by_member_id = public.current_member_id())
  );

-- Settlements: only sender, recipient, or creator can read/write/delete
drop policy if exists st_select on public.settlements;
create policy st_select on public.settlements for select to authenticated
  using (
    public.is_household_member(household_id)
    and public.current_member_id() in (from_member_id, to_member_id, created_by_member_id)
  );

drop policy if exists st_insert on public.settlements;
create policy st_insert on public.settlements for insert to authenticated
  with check (
    public.is_household_member(household_id)
    and public.member_in_household(from_member_id, household_id)
    and public.member_in_household(to_member_id, household_id)
    and public.current_member_id() in (from_member_id, to_member_id)
  );

drop policy if exists st_delete on public.settlements;
create policy st_delete on public.settlements for delete to authenticated
  using (
    public.is_household_member(household_id)
    and created_by_member_id = public.current_member_id()
  );
