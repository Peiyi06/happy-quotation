"use client";

import {useEffect,useId,useRef,useState} from "react";

export type HotelLibraryImage={path:string;url:string;name:string;libraryImageId?:string;libraryPlaceId?:string;source?:string};
export type HotelLibraryProfile={
  libraryId:string;version:string;name:string;cityArea:string;starRating:string;
  roomSize:number|"";openingYear:string;renovationYear:string;nearbyNotes:string;images:HotelLibraryImage[];
};

type Props={
  value:string;
  onChange:(value:string)=>void;
  onSelect:(hotel:HotelLibraryProfile)=>void;
  t:(en:string,zh:string)=>string;
  disabled?:boolean;
};

export default function HotelLibrarySearch({value,onChange,onSelect,t,disabled}:Props){
  const id=useId();
  const root=useRef<HTMLDivElement>(null);
  const [open,setOpen]=useState(false);
  const [result,setResult]=useState<{query:string;hotels:HotelLibraryProfile[];error:boolean}|null>(null);
  const [active,setActive]=useState(-1);
  const query=value.trim();
  const current=result?.query===query?result:null;
  const hotels=current?.hotels||[];
  const loading=open&&!!query&&!current;
  const expanded=open&&!!query&&!disabled;

  useEffect(()=>{
    if(!open||!query||disabled) return;
    const abort=new AbortController();
    const timer=window.setTimeout(async()=>{
      try{
        const response=await fetch("/api/internal-hotel-library?q="+encodeURIComponent(query),{cache:"no-store",signal:abort.signal});
        const payload=await response.json();
        if(abort.signal.aborted) return;
        if(!response.ok||!payload.ok) throw new Error("Search unavailable");
        setResult({query,hotels:Array.isArray(payload.hotels)?payload.hotels:[],error:false});
      }catch{
        if(!abort.signal.aborted) setResult({query,hotels:[],error:true});
      }
    },220);
    return ()=>{window.clearTimeout(timer);abort.abort();};
  },[open,query,disabled]);

  useEffect(()=>{
    if(expanded&&active>=0) document.getElementById(id+"-option-"+active)?.scrollIntoView({block:"nearest"});
  },[active,expanded,id]);

  const choose=(hotel:HotelLibraryProfile)=>{
    if(disabled) return;
    onSelect(hotel);
    setActive(-1);
    setOpen(false);
    setResult(null);
  };

  return <div className="field hotel-library-search" ref={root} onBlur={e=>{
    if(!root.current?.contains(e.relatedTarget)){setOpen(false);setActive(-1);}
  }}>
    <label htmlFor={id}>{t("Hotel Name","酒店名称")}</label>
    <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={expanded}
      aria-controls={expanded?id+"-list":undefined}
      aria-activedescendant={expanded&&active>=0&&hotels[active]?id+"-option-"+active:undefined}
      value={value} autoComplete="off" disabled={disabled}
      placeholder={t("Search or enter hotel name","搜索或输入酒店名称")}
      onFocus={()=>{setOpen(true);setResult(null);}}
      onChange={e=>{onChange(e.target.value);setResult(null);setActive(-1);setOpen(true);}}
      onKeyDown={e=>{
        if(e.key==="Escape"){setOpen(false);setActive(-1);e.preventDefault();}
        else if(e.key==="ArrowDown"){setOpen(true);setActive(i=>Math.min(i+1,hotels.length-1));e.preventDefault();}
        else if(e.key==="ArrowUp"){setActive(i=>Math.max(-1,i-1));e.preventDefault();}
        else if(e.key==="Enter"&&expanded&&active>=0&&hotels[active]){choose(hotels[active]);e.preventDefault();}
      }}/>
    {expanded&&<div className="hotel-library-results">
      <div className="hotel-library-results-label">{t("Hotel Library","酒店资料库")}</div>
      {loading?<div className="hotel-library-hint" role="status">{t("Searching…","搜索中…")}</div>:
        current?.error?<div className="hotel-library-hint" role="status">{t("Search unavailable. You can still enter details manually.","暂时无法搜索，可继续手动填写。")}</div>:
        !hotels.length?<div className="hotel-library-hint" role="status">{t("No saved hotel found. Enter the details to save a new hotel.","尚未找到酒店，填写资料后会保存为新酒店。")}</div>:null}
      <div id={id+"-list"} role="listbox" aria-label={t("Saved hotels","已保存的酒店")}>
        {hotels.map((hotel,index)=><div key={hotel.libraryId} role="option" id={id+"-option-"+index}
          aria-selected={active===index} className={"hotel-library-option"+(active===index?" active":"")}
          onMouseDown={e=>e.preventDefault()} onClick={()=>choose(hotel)}>
          {hotel.images?.[0]?.url&&<img src={hotel.images[0].url} alt=""/>}
          <div><strong>{hotel.name}</strong><small>{[hotel.cityArea||t("City not specified","未填写城市"),hotel.starRating,hotel.roomSize!==""?hotel.roomSize+" m²":"",hotel.images?.length?hotel.images.length+" "+t("photos","张照片"):""].filter(Boolean).join(" · ")}</small></div>
        </div>)}
      </div>
    </div>}
  </div>;
}
