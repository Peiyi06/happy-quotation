import { NextResponse } from "next/server";
import { internalDb, internalToken } from "@/lib/internalSession";

export async function GET(){
  const token=await internalToken();
  if(!token) return NextResponse.json({error:"Unauthorized"},{status:401});
  const db=internalDb();
  const {data,error}=await db.rpc("staff_list_itineraries",{p_token:token});
  if(error) return NextResponse.json({error:error.message},{status:500});
  return NextResponse.json({itineraries:Array.isArray(data)?data:[]});
}

export async function POST(request:Request){
  const token=await internalToken();
  if(!token) return NextResponse.json({error:"Unauthorized"},{status:401});
  const body=await request.json();
  const db=internalDb();
  if(body.action==="save_cover"){
    if(!body.id||!Object.prototype.hasOwnProperty.call(body,"coverImage")){
      return NextResponse.json({error:"Itinerary ID and cover settings are required"},{status:400});
    }
    const {data,error}=await db.rpc("staff_save_itinerary_cover",{
      p_token:token,
      p_cover:body.coverImage,
      p_id:body.id
    });
    if(error||!data?.ok) return NextResponse.json({error:data?.error||error?.message||"Unable to save cover"},{status:400});
    // A cover change must not rewrite the itinerary or synchronize the Hotel Library.
    return NextResponse.json(data);
  }
  const {data,error}=await db.rpc("staff_save_itinerary",{
    p_token:token,
    p_payload:body.payload||{},
    p_id:body.id||null
  });
  if(error||!data?.ok) return NextResponse.json({error:data?.error||error?.message||"Unable to save itinerary"},{status:400});
  // Hotel Library synchronization is deliberately separate: the itinerary is
  // already saved, so a library outage must never report the itinerary as lost.
  let hotelLibrary:any;
  try{
    const sync=await db.rpc("staff_sync_hotel_library",{
      p_token:token,p_itinerary_id:data.id,
      p_updates:Array.isArray(body.hotelLibraryUpdates)?body.hotelLibraryUpdates:[]
    });
    hotelLibrary=sync.error||!sync.data?.ok?{ok:false}:sync.data;
  }catch{hotelLibrary={ok:false};}
  return NextResponse.json({...data,hotelLibrary});
}
