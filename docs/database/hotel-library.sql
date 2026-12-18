-- Additive Hotel Library setup. Apply before deploying the matching application.
-- Existing itineraries and Travel Media Library records are not modified.
begin;

create schema if not exists hotel_library_private;
revoke all on schema hotel_library_private from public, anon, authenticated;

create or replace function hotel_library_private.normalize(value text)
returns text language sql immutable set search_path = ''
as $$ select lower(regexp_replace(btrim(coalesce(value,'')), '[[:space:]]+', ' ', 'g')) $$;

create table if not exists hotel_library_private.hotels (
  id uuid primary key default gen_random_uuid(),
  name_key text not null check (name_key <> ''),
  city_key text not null,
  profile jsonb not null,
  updated_by uuid not null references public.staff_accounts(id),
  updated_at timestamptz not null default now(),
  unique (name_key, city_key)
);
alter table hotel_library_private.hotels enable row level security;
revoke all on hotel_library_private.hotels from public, anon, authenticated;

-- Only copy hotel fields; never copy guest information, nights or pricing.
-- Reuse registered media by storage path, not caller-supplied URLs.
create or replace function hotel_library_private.profile(h jsonb)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'name', left(btrim(coalesce(h->>'name','')),500),
    'cityArea', left(btrim(coalesce(h->>'cityArea','')),500),
    'starRating', left(btrim(coalesce(h->>'starRating','')),80),
    'roomSize', case when coalesce(h->>'roomSize','') ~ '^[0-9]{1,7}(\.[0-9]{1,4})?$'
      then to_jsonb((h->>'roomSize')::numeric) else '""'::jsonb end,
    'openingYear', case when coalesce(h->>'openingYear','') ~ '^[0-9]{4}$' then h->>'openingYear' else '' end,
    'renovationYear', case when coalesce(h->>'renovationYear','') ~ '^[0-9]{4}$' then h->>'renovationYear' else '' end,
    'nearbyNotes', left(coalesce(h->>'nearbyNotes',''),10000),
    'images', coalesce((
      select jsonb_agg(jsonb_build_object(
        'path',m.storage_path,'url',m.image_url,'name',m.original_name,
        'libraryImageId',m.id,'libraryPlaceId',m.place_id,'source','library'
      ) order by a.ord)
      from jsonb_array_elements(case when jsonb_typeof(h->'images')='array' then h->'images' else '[]'::jsonb end)
        with ordinality as a(img,ord)
      join public.travel_place_images m on m.storage_path=a.img->>'path'
      join public.travel_places p on p.id=m.place_id and p.place_type='hotel'
      where a.ord <= 5
    ),'[]'::jsonb)
  )
$$;

-- Backfill once from all non-deleted saved itineraries; prefer the most complete
-- record for each normalized name and city, then the most recently saved one.
with source as (
  select i.owner_id, i.updated_at, i.id as itinerary_id, a.ord,
    hotel_library_private.profile(a.hotel) as p
  from public.itineraries i
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(i.itinerary_data->'hotels')='array'
      then i.itinerary_data->'hotels' else '[]'::jsonb end
  ) with ordinality as a(hotel,ord)
  where i.deleted_at is null
), ranked as (
  select *, hotel_library_private.normalize(p->>'name') as nk,
    hotel_library_private.normalize(p->>'cityArea') as ck,
    (select count(*) from jsonb_each_text(p - 'name' - 'cityArea' - 'images') f where btrim(f.value)<>'')
      + jsonb_array_length(p->'images') as completeness
  from source where btrim(p->>'name')<>''
)
insert into hotel_library_private.hotels(name_key,city_key,profile,updated_by,updated_at)
select distinct on (nk,ck) nk,ck,p,owner_id,coalesce(updated_at,now())
from ranked
order by nk,ck,completeness desc,updated_at desc nulls last,itinerary_id,ord
on conflict (name_key,city_key) do nothing;

-- The app uses custom staff sessions (not Supabase Auth). Match its existing
-- staff_me authorization boundary on both RPCs. The backing schema is private.
create or replace function public.staff_search_hotel_library(p_token uuid,p_query text,p_limit integer default 10)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare q text := hotel_library_private.normalize(left(p_query,500)); result jsonb;
begin
  if coalesce(public.staff_me(p_token)->>'id','')='' then
    return jsonb_build_object('ok',false,'error','Unauthorized');
  end if;
  if q='' then return jsonb_build_object('ok',true,'hotels','[]'::jsonb); end if;
  select coalesce(jsonb_agg(m.profile || jsonb_build_object('libraryId',m.id,'version',m.updated_at) order by m.rank,m.updated_at desc,m.id),'[]'::jsonb)
    into result
  from (
    select h.*, case when h.name_key=q then 0 when strpos(h.name_key,q)=1 then 1
      when strpos(h.name_key,q)>0 then 2 else 3 end rank
    from hotel_library_private.hotels h
    where strpos(h.name_key,q)>0 or strpos(h.city_key,q)>0
       or exists (
          select 1 from public.travel_places p
          cross join lateral unnest(p.aliases) as a(alias)
          where p.place_type='hotel'
            and hotel_library_private.normalize(p.canonical_name)=h.name_key
            and hotel_library_private.normalize(p.city_area)=h.city_key
            and strpos(hotel_library_private.normalize(alias),q)>0
       )
    order by rank,h.updated_at desc,h.id
    limit greatest(1,least(coalesce(p_limit,10),15))
  ) m;
  return jsonb_build_object('ok',true,'hotels',result);
end $$;

-- The itinerary is already saved successfully by staff_save_itinerary.
-- Read only that saved, authorized itinerary; insert new entries, never implicitly
-- overwrite existing ones. An explicit update must match the selected version.
create or replace function public.staff_sync_hotel_library(p_token uuid,p_itinerary_id uuid,p_updates jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare staff uuid; itinerary public.itineraries%rowtype; h jsonb; p jsonb;
  nk text; ck text; instruction jsonb; saved hotel_library_private.hotels%rowtype;
  warnings jsonb := '[]'::jsonb; synced integer := 0; changed boolean;
begin
  staff := nullif(public.staff_me(p_token)->>'id','')::uuid;
  if staff is null then return jsonb_build_object('ok',false,'error','Unauthorized'); end if;
  select * into itinerary from public.itineraries where id=p_itinerary_id and deleted_at is null;
  if not found or (itinerary.owner_id<>staff and coalesce(public.internal_user_quote_access(p_token),'')<>'all') then
    return jsonb_build_object('ok',false,'error','Not allowed');
  end if;
  if jsonb_typeof(p_updates) is distinct from 'array' then p_updates:='[]'::jsonb; end if;
  for h in select value from jsonb_array_elements(
    case when jsonb_typeof(itinerary.itinerary_data->'hotels')='array'
      then itinerary.itinerary_data->'hotels' else '[]'::jsonb end)
  loop
    p := hotel_library_private.profile(h);
    nk := hotel_library_private.normalize(p->>'name');
    ck := hotel_library_private.normalize(p->>'cityArea');
    if nk='' then continue; end if;
    select value into instruction from jsonb_array_elements(p_updates)
      where value->>'hotelId'=h->>'id' limit 1;
    changed:=false;
    if instruction is not null then
      update hotel_library_private.hotels
      set profile=p,updated_at=clock_timestamp(),updated_by=staff
      where id::text=instruction->>'libraryId'
        and to_jsonb(updated_at)=instruction->'version'
        and name_key=nk and city_key=ck
      returning * into saved;
      if not found then
        warnings:=warnings || jsonb_build_array(jsonb_build_object('hotel',p->>'name','code','conflict'));
        continue;
      end if;
      synced:=synced+1; changed:=true;
    else
      insert into hotel_library_private.hotels(name_key,city_key,profile,updated_by)
      values(nk,ck,p,staff)
      on conflict (name_key,city_key) do nothing;
      if found then synced:=synced+1; changed:=true; end if;
    end if;
    if changed and (case when jsonb_typeof(h->'images')='array' then jsonb_array_length(h->'images') else 0 end)>jsonb_array_length(p->'images') then
      warnings:=warnings || jsonb_build_array(jsonb_build_object('hotel',p->>'name','code','unregistered_images'));
    end if;
  end loop;
  return jsonb_build_object('ok',true,'synced',synced,'warnings',warnings);
end $$;

revoke execute on function public.staff_search_hotel_library(uuid,text,integer) from public;
revoke execute on function public.staff_sync_hotel_library(uuid,uuid,jsonb) from public;
grant execute on function public.staff_search_hotel_library(uuid,text,integer) to anon, authenticated;
grant execute on function public.staff_sync_hotel_library(uuid,uuid,jsonb) to anon, authenticated;
revoke all on all functions in schema hotel_library_private from public,anon,authenticated;

commit;
