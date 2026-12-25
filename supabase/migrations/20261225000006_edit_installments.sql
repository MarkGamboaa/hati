-- Hati — Allow payer or creator to update their installment plans.

drop policy if exists ip_update on public.installment_plans;
create policy ip_update on public.installment_plans for update to authenticated
  using (
    public.is_household_member(household_id)
    and (created_by_member_id = public.current_member_id() or paid_by_member_id = public.current_member_id())
  )
  with check (
    public.is_household_member(household_id)
    and public.member_in_household(paid_by_member_id, household_id)
  );
