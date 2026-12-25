-- Hati — Allow a single recurring template (e.g. twice-a-month Allowance on 5th & 20th)
-- to generate two bills in the same cycle_month with different due dates.

alter table public.expenses drop constraint if exists expenses_template_id_cycle_month_key;
alter table public.expenses
  add constraint expenses_template_id_cycle_month_due_date_key
  unique (template_id, cycle_month, due_date);
