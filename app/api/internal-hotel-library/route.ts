import { NextResponse } from "next/server";
import { internalDb, internalToken } from "@/lib/internalSession";

export async function GET(request:Request){
  const token=await internalToken();
  if(!token) return NextResponse.json({error:"Unauthorized"},{status:401});
  const query=(new URL(request.url).searchParams.get("q")||"").trim().slice(0,500);
  const db=internalDb();
  const {data,error}=await db.rpc("staff_search_hotel_library",{p_token:token,p_query:query,p_limit:10});
  if(error||!data?.ok) return NextResponse.json({error:data?.error||"Unable to search Hotel Library"},{status:data?.error==="Unauthorized"?401:503});
  return NextResponse.json(data,{headers:{"Cache-Control":"no-store"}});
}
