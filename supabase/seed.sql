-- Hati — first-time household bootstrap.
-- Run once in the Supabase SQL editor AFTER the migration.
-- Replace the emails/names below with your family's Google accounts.

do $$
declare
  hid uuid;
begin
  insert into public.households (name) values ('Home') returning id into hid;

  -- Inviting an email pre-creates the matching member profile (trigger).
  insert into public.allowed_emails (email, household_id, role, display_name) values
    ('gamboamark8@gmail.com',  hid, 'owner',  'Mark'),
    ('gamboamark21@gmail.com', hid, 'member', 'Sister'),
    ('gamboamark31@gmail.com', hid, 'member', 'Mom');

  update public.members set sort_order = case display_name
    when 'Mark' then 0 when 'Sister' then 1 when 'Mom' then 2 else 9 end
  where household_id = hid;

  insert into public.billing_accounts (household_id, name, cutoff_day, due_day) values
    (hid, 'SPayLater', 5, 27),
    (hid, 'Cash / E-Wallet', null, null);

  insert into public.recurring_templates (household_id, title, default_payer_id, billing_day, default_splits_json)
  select hid, t.title, (select id from public.members where household_id = hid and role = 'owner' limit 1),
         t.day, t.splits::jsonb
  from (values
    ('Meralco', 20, '{"mode":"equal","shares":[]}'),
    ('DITO Broadband', 15, '{"mode":"equal","shares":[]}'),
    ('Water', 10, '{"mode":"equal","shares":[]}')
  ) as t(title, day, splits);
end $$;
