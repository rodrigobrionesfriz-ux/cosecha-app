-- Guías ingresadas desde el PDF o el XML de la guía electrónica
alter table public.gd_guias drop constraint if exists gd_guias_origen_dato_check;
alter table public.gd_guias add constraint gd_guias_origen_dato_check check (origen_dato in ('manual','foto','excel','pdf','xml'));
