-- Preserve Hero Cover metadata in ordinary saves and update it independently.
-- Replaces the existing RPC in place; no table, grants, or itinerary data change.
CREATE OR REPLACE FUNCTION public.staff_save_itinerary(p_token uuid, p_payload jsonb, p_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  uid uuid := public.internal_user_id(p_token);
  qa text := public.internal_user_quote_access(p_token);
  existing_owner uuid;
  target_id uuid;
  new_no text;
  try_no integer := 0;
  source_id uuid := nullif(p_payload->>'source_inquiry_id','')::uuid;
  cover_only boolean := coalesce(p_payload->>'action' = 'save_cover',false);
  new_cover jsonb := p_payload->'coverImage';
begin
  if uid is null then
    return jsonb_build_object('ok',false,'error','Unauthorized');
  end if;

  if cover_only and p_id is null then
    return jsonb_build_object('ok',false,'error','Itinerary ID is required for a cover update');
  end if;

  if source_id is not null and public.staff_get_inquiry(p_token,source_id)='{}'::jsonb then
    return jsonb_build_object('ok',false,'error','Source inquiry not accessible');
  end if;

  if p_id is not null then
    select owner_id into existing_owner
    from public.itineraries
    where id=p_id and deleted_at is null
    for update;

    if existing_owner is null then
      return jsonb_build_object('ok',false,'error','Itinerary not found');
    end if;

    if existing_owner <> uid and coalesce(qa,'') <> 'all' then
      return jsonb_build_object('ok',false,'error','Not allowed');
    end if;

    -- A cover update touches only the cover key, not an editor snapshot.
    if cover_only then
      if new_cover is null or jsonb_typeof(new_cover) not in ('object','null')
        or (jsonb_typeof(new_cover)='object' and (
          coalesce(new_cover->>'url','') !~ '^https?://'
          or coalesce(new_cover->>'path','')=''
          or coalesce(new_cover->>'position','') not in ('left','center','right')
          or coalesce(new_cover->>'overlay','') not in ('light','standard','strong')
          or coalesce(jsonb_typeof(new_cover->'brightness'),'') <> 'number'
          or case when jsonb_typeof(new_cover->'brightness')='number'
                  then (new_cover->>'brightness')::numeric not between 70 and 130
                  else true end
        )) then
        return jsonb_build_object('ok',false,'error','Invalid cover settings');
      end if;
      update public.itineraries
      set itinerary_data=jsonb_set(coalesce(itinerary_data,'{}'::jsonb),'{coverImage}',new_cover,true),
          updated_at=now()
      where id=p_id;
      return jsonb_build_object('ok',true,'id',p_id);
    end if;

    update public.itineraries
    set
      source_inquiry_id=source_id,
      title=coalesce(p_payload->>'title',''),
      destination=coalesce(p_payload->>'destination',''),
      days_count=greatest(1,coalesce((p_payload->>'days_count')::integer,1)),
      nights_count=greatest(0,coalesce((p_payload->>'nights_count')::integer,0)),
      customer_name=coalesce(p_payload->>'customer_name',''),
      status=coalesce(nullif(p_payload->>'status',''),'draft'),
      -- Existing editor clients omit coverImage. Preserve the saved value
      -- atomically, including explicit removal (JSON null). Older export
      -- clients that still provide coverImage remain backward compatible.
      itinerary_data=coalesce(p_payload->'itinerary_data','{}'::jsonb)
        || case when not (coalesce(p_payload->'itinerary_data','{}'::jsonb) ? 'coverImage')
                 and itinerary_data ? 'coverImage'
                then jsonb_build_object('coverImage',itinerary_data->'coverImage')
                else '{}'::jsonb end,
      updated_at=now()
    where id=p_id;

    return jsonb_build_object('ok',true,'id',p_id);
  end if;

  loop
    new_no := 'IT-' || to_char(now(),'YYMMDD') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text),1,4));
    exit when not exists(select 1 from public.itineraries where itinerary_no=new_no);
    try_no := try_no + 1;
    if try_no > 10 then
      return jsonb_build_object('ok',false,'error','Unable to generate itinerary number');
    end if;
  end loop;

  insert into public.itineraries(
    itinerary_no,owner_id,source_inquiry_id,title,destination,days_count,nights_count,customer_name,status,itinerary_data
  )
  values(
    new_no,uid,source_id,
    coalesce(p_payload->>'title',''),
    coalesce(p_payload->>'destination',''),
    greatest(1,coalesce((p_payload->>'days_count')::integer,1)),
    greatest(0,coalesce((p_payload->>'nights_count')::integer,0)),
    coalesce(p_payload->>'customer_name',''),
    coalesce(nullif(p_payload->>'status',''),'draft'),
    coalesce(p_payload->'itinerary_data','{}'::jsonb)
  )
  returning id into target_id;

  return jsonb_build_object('ok',true,'id',target_id,'itinerary_no',new_no);
end;
$function$;


-- Dedicated API entry point. If the application is deployed before migration,
-- this RPC fails safely rather than invoking the older full-record save.
-- The existing staff_save_itinerary function performs all authorization.
create or replace function public.staff_save_itinerary_cover(
  p_token uuid, p_id uuid, p_cover jsonb
) returns jsonb
language sql
security invoker
set search_path = ''
as $function$
  select public.staff_save_itinerary(
    p_token, jsonb_build_object('action','save_cover','coverImage',p_cover), p_id
  );
$function$;
revoke all on function public.staff_save_itinerary_cover(uuid,uuid,jsonb) from public;
grant execute on function public.staff_save_itinerary_cover(uuid,uuid,jsonb) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
