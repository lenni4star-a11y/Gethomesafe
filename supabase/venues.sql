-- Goodway: Lokale bewerten (LGBTQIA+-, BIPoC-, FLINTA*-freundlich, „Sicherer Hafen“)
-- Einmal im Supabase-Dashboard ausführen: SQL Editor → „New query“ → diesen Text einfügen → „Run“.
-- Kann gefahrlos mehrmals ausgeführt werden.
--
-- Datenschutz:
--  * Gespeichert werden nur Häkchen: Lokal-Schlüssel (Stadt, Name, Lage), freundlich/nicht freundlich
--    je Gruppe und ausgewählte Gründe. Keine Notiz, kein Name einer Person, keine Uhrzeit,
--    kein Standort der bewertenden Person, kein Account.
--  * „device“ ist eine zufällige Kennung, die nur auf dem Handy entsteht. Sie wird hier nur als
--    Hash gespeichert und dient dazu, dass jedes Gerät pro Lokal nur eine Stimme hat.
--  * Datum nur auf den Tag genau. Bewertungen älter als zwei Jahre zählen nicht und werden gelöscht.
--  * Niemand kann die Tabelle direkt lesen. Es gibt nur drei Funktionen:
--    venue_put (eigene Bewertung schreiben/ersetzen), venue_delete (eigene löschen),
--    venue_summary (Zählung je Lokal für eine Stadt, ohne die eigene Stimme).

create table if not exists public.venue_ratings (
  device_hash text not null,
  venue_key   text not null check (char_length(venue_key) between 5 and 120),
  city        text not null check (char_length(city) between 2 and 30),
  queer       smallint check (queer in (-1, 1)),
  bipoc       smallint check (bipoc in (-1, 1)),
  flinta      smallint check (flinta in (-1, 1)),
  good        text[] not null default '{}',
  bad         text[] not null default '{}',
  day         date not null default current_date,
  primary key (device_hash, venue_key)
);
create index if not exists venue_ratings_city on public.venue_ratings (city);

alter table public.venue_ratings enable row level security;
-- keine Policies: direkter Zugriff ist für alle gesperrt, nur die Funktionen unten dürfen zugreifen
revoke all on table public.venue_ratings from anon, authenticated;

create or replace function public.venue_put(
  p_device text, p_key text, p_city text,
  p_queer smallint, p_bipoc smallint, p_flinta smallint,
  p_good text[], p_bad text[]
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  h text := encode(sha256(convert_to(coalesce(p_device, ''), 'UTF8')), 'hex');
  g text[] := array(select distinct x from unnest(coalesce(p_good, '{}')) x where x in ('helps', 'awareness', 'wait', 'allgender'));
  b text[] := array(select distinct x from unnest(coalesce(p_bad, '{}')) x where x in ('ignored', 'staff', 'door'));
begin
  if char_length(coalesce(p_device, '')) < 20 then return false; end if;
  if coalesce(p_queer, 0) not in (-1, 0, 1) or coalesce(p_bipoc, 0) not in (-1, 0, 1) or coalesce(p_flinta, 0) not in (-1, 0, 1) then
    return false;
  end if;
  -- leere Bewertung: nichts speichern
  if coalesce(p_queer, 0) = 0 and coalesce(p_bipoc, 0) = 0 and coalesce(p_flinta, 0) = 0 and cardinality(g) = 0 and cardinality(b) = 0 then
    return false;
  end if;
  delete from venue_ratings where day < current_date - 730;
  -- Schutz gegen Spam: höchstens 20 Bewertungen pro Gerät und Tag, höchstens 200.000 insgesamt
  if (select count(*) from venue_ratings where device_hash = h and day = current_date and venue_key <> p_key) >= 20 then
    return false;
  end if;
  if (select count(*) from venue_ratings) >= 200000 then return false; end if;
  insert into venue_ratings (device_hash, venue_key, city, queer, bipoc, flinta, good, bad, day)
  values (h, p_key, p_city, nullif(p_queer, 0), nullif(p_bipoc, 0), nullif(p_flinta, 0), g, b, current_date)
  on conflict (device_hash, venue_key) do update
    set city = excluded.city, queer = excluded.queer, bipoc = excluded.bipoc, flinta = excluded.flinta,
        good = excluded.good, bad = excluded.bad, day = excluded.day;
  return true;
end;
$$;

create or replace function public.venue_delete(p_device text, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from venue_ratings
  where device_hash = encode(sha256(convert_to(coalesce(p_device, ''), 'UTF8')), 'hex') and venue_key = p_key;
  return found;
end;
$$;

-- Zählung je Lokal einer Stadt. Die Stimme des fragenden Geräts ist nicht dabei (die zählt die App selbst).
create or replace function public.venue_summary(p_city text, p_device text)
returns table (
  venue_key text,
  queer_yes int, queer_no int, bipoc_yes int, bipoc_no int, flinta_yes int, flinta_no int,
  good jsonb, bad jsonb
)
language sql
security definer
set search_path = public
as $$
  with r as (
    select * from venue_ratings
    where city = p_city
      and day >= current_date - 730
      and device_hash <> encode(sha256(convert_to(coalesce(p_device, ''), 'UTF8')), 'hex')
  )
  select
    r.venue_key,
    count(*) filter (where r.queer = 1)::int,  count(*) filter (where r.queer = -1)::int,
    count(*) filter (where r.bipoc = 1)::int,  count(*) filter (where r.bipoc = -1)::int,
    count(*) filter (where r.flinta = 1)::int, count(*) filter (where r.flinta = -1)::int,
    (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
       select k, count(*) n from r r2 cross join unnest(r2.good) k where r2.venue_key = r.venue_key group by k) s),
    (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
       select k, count(*) n from r r2 cross join unnest(r2.bad) k where r2.venue_key = r.venue_key group by k) s)
  from r
  group by r.venue_key;
$$;

revoke all on function public.venue_put(text, text, text, smallint, smallint, smallint, text[], text[]) from public;
revoke all on function public.venue_delete(text, text) from public;
revoke all on function public.venue_summary(text, text) from public;
grant execute on function public.venue_put(text, text, text, smallint, smallint, smallint, text[], text[]) to anon;
grant execute on function public.venue_delete(text, text) to anon;
grant execute on function public.venue_summary(text, text) to anon;
