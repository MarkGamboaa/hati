-- Hati — Participant-only recurring bill templates (any member can create/edit templates they're part of).

create or replace function public.can_view_template(payer_id uuid, splits jsonb)
returns boolean language sql stable security definer set search_path = ''
as $$
  select
    payer_id = public.current_member_id()
    or jsonb_array_length(coalesce(splits->'shares', '[]'::jsonb)) = 0
    or exists (
      select 1
      from jsonb_array_elements(coalesce(splits->'shares', '[]'::jsonb)) s
      where (s->>'member_id')::uuid = public.current_member_id()
    )
$$;

grant execute on function public.can_view_template(uuid, jsonb) to authenticated;

drop policy if exists rt_select on public.recurring_templates;
create policy rt_select on public.recurring_templates for select to authenticated
  using (
    public.is_household_member(household_id)
    and public.can_view_template(default_payer_id, default_splits_json)
  );

drop policy if exists rt_write on public.recurring_templates;
create policy rt_write on public.recurring_templates for all to authenticated
  using (
    public.is_household_member(household_id)
    and public.can_view_template(default_payer_id, default_splits_json)
  )
  with check (
    public.is_household_member(household_id)
    and public.member_in_household(default_payer_id, household_id)
    and public.can_view_template(default_payer_id, default_splits_json)
  );
