// Isolated database regression: npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
// No project credentials or production data are used.
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.itineraries (
      id uuid primary key default gen_random_uuid(), owner_id uuid not null,
      itinerary_no text unique, source_inquiry_id uuid, title text, destination text,
      days_count integer, nights_count integer, customer_name text, status text,
      itinerary_data jsonb, deleted_at timestamptz, updated_at timestamptz
    );
    create function public.internal_user_id(token uuid) returns uuid language sql as
      $$select case when token='00000000-0000-0000-0000-000000000000' then null else token end$$;
    create function public.internal_user_quote_access(token uuid) returns text language sql as
      $$select case when token='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' then 'all' else null end$$;
    create function public.staff_get_inquiry(token uuid, record_id uuid) returns jsonb language sql as
      $$select '{}'::jsonb$$;
  `);
  await db.exec(await readFile(new URL("../docs/database/hero-cover-persistence.sql",import.meta.url),"utf8"));
  const owner="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const other="bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const manager="eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";
  const invalid="00000000-0000-0000-0000-000000000000";
  const base={title:"Test itinerary",destination:"Japan",days_count:9,nights_count:6,status:"draft",itinerary_data:{days:[{title:"Day 1"}],hotels:[{name:"Hotel"}],customerPrices:[{price:"2999"}]}};
  const cover={path:"itinerary/cover.webp",url:"https://example.test/cover.webp",name:"cover.webp",position:"right",overlay:"strong",brightness:115};
  async function save(payload,id=null,token=owner){
    const response=await db.query("select public.staff_save_itinerary($1::uuid,$2::jsonb,$3::uuid) as result",[token,JSON.stringify(payload),id]);
    return response.rows[0].result;
  }
  async function saveCover(cover,id,token=owner){
    return (await db.query("select public.staff_save_itinerary_cover($1::uuid,$2::uuid,$3::jsonb) as result",[token,id,JSON.stringify(cover)])).rows[0].result;
  }
  async function row(id){
    return (await db.query("select title,days_count,nights_count,itinerary_data from itineraries where id=$1::uuid",[id])).rows[0];
  }

  const created=await save(base);assert.equal(created.ok,true);
  const id=created.id;
  const before=await row(id);
  assert.equal((await saveCover(cover,id)).ok,true);
  assert.deepEqual(await row(id),{...before,itinerary_data:{...before.itinerary_data,coverImage:cover}});
  console.log("PASS cover-only save preserves itinerary details");

  assert.equal((await save({...base,title:"Updated itinerary",itinerary_data:{...base.itinerary_data,days:[{title:"Day 1 revised"}]}},id)).ok,true);
  let stored=await row(id);
  assert.equal(stored.title,"Updated itinerary");
  assert.deepEqual(stored.itinerary_data.coverImage,cover);
  assert.equal(stored.itinerary_data.days[0].title,"Day 1 revised");
  console.log("PASS normal save preserves saved cover");

  const updated={...cover,position:"left",overlay:"light",brightness:90};
  assert.equal((await saveCover(updated,id)).ok,true);
  assert.equal((await save({...base,title:"Second revision"},id)).ok,true);
  assert.deepEqual((await row(id)).itinerary_data.coverImage,updated);
  console.log("PASS stale editor payload cannot overwrite updated cover");

  assert.equal((await saveCover(cover,id,other)).ok,false);
  assert.equal((await saveCover(cover,id,invalid)).ok,false);
  assert.equal((await save({action:"save_cover",coverImage:{...cover,brightness:180}},id)).ok,false);
  assert.equal((await save({action:"save_cover"},id)).ok,false);
  assert.equal((await save({action:"save_cover",coverImage:cover},null)).ok,false);
  assert.deepEqual((await row(id)).itinerary_data.coverImage,updated);
  console.log("PASS authorization and invalid cover checks");

  assert.equal((await saveCover(null,id,manager)).ok,true);
  assert.equal((await save({...base,title:"After removal"},id)).ok,true);
  assert.equal((await row(id)).itinerary_data.coverImage,null);
  console.log("PASS explicit remove remains removed after editor save");

  assert.equal((await save({...base,itinerary_data:{...base.itinerary_data,coverImage:cover}},id)).ok,true);
  assert.deepEqual((await row(id)).itinerary_data.coverImage,cover);
  console.log("PASS compatibility with legacy export clients");

  await db.query("update itineraries set deleted_at=now() where id=$1::uuid",[id]);
  assert.equal((await saveCover(updated,id)).ok,false);
  console.log("PASS deleted itineraries cannot be modified");
  console.log("Hero Cover database regression passed.");
} finally { await db.close(); }
