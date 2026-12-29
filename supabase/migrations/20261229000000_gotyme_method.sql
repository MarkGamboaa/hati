-- Hati — Add GoTyme Bank to allowed settlement payment methods.

alter table public.settlements drop constraint if exists settlements_method_check;
alter table public.settlements
  add constraint settlements_method_check
  check (method in ('GCash', 'Maya', 'MariBank', 'GoTyme', 'Bank Transfer', 'Cash'));
