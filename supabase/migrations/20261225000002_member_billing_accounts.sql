-- Hati — Allow any household member to add/edit their own billing accounts
-- (e.g. Mark's SPayLater, Micah's SPayLater, Mom's Credit Card with separate cut-off/due days).

drop policy if exists ba_write on public.billing_accounts;
create policy ba_write on public.billing_accounts for all to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
