-- Hati — Allow either party (payer or split participant) to flip settled bills to 'paid'
-- via recordSettlement, without granting broader edit/delete rights on the expense.

create or replace function public.mark_expenses_settled(p_ids uuid[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.expenses e
     set status = 'paid'
   where e.id = any(p_ids)
     and e.status <> 'draft'
     and public.is_household_member(e.household_id)
     and (
       e.paid_by_member_id = public.current_member_id()
       or e.created_by_member_id = public.current_member_id()
       or exists (
         select 1 from public.expense_splits s
         where s.expense_id = e.id
           and s.member_id = public.current_member_id()
       )
     );
end;
$$;

grant execute on function public.mark_expenses_settled(uuid[]) to authenticated;
