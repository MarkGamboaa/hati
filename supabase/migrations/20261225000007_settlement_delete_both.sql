-- Hati — Allow either the sender or recipient of a settlement to delete it.

drop policy if exists st_delete on public.settlements;
create policy st_delete on public.settlements for delete to authenticated
  using (
    public.is_household_member(household_id)
    and public.current_member_id() in (from_member_id, to_member_id, created_by_member_id)
  );
