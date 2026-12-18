"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {useWorkspaceLanguage} from "@/components/WorkspaceLanguage";

type CoverImage={
  path:string;
  url:string;
  name:string;
  position:"left"|"center"|"right";
  overlay:"light"|"standard"|"strong";
  brightness:number;
};

type Props={
  fileName:string;
  itineraryId:string;
  initialCover:CoverImage|null;
  autoCoverUrl:string;
  pdfStyle:"basic"|"concept-a"|"concept-b"|"concept-c";
};

export default function ItineraryExportToolbar({fileName,itineraryId,initialCover,autoCoverUrl,pdfStyle}:Props){
  const router=useRouter();
  const pathname=usePathname();
  const {language}=useWorkspaceLanguage();
  const t=(en:string,zh:string)=>language==="zh"?zh:en;
  const [cover,setCover]=useState<CoverImage|null>(initialCover);
  const [savedCover,setSavedCover]=useState<CoverImage|null>(initialCover);
  const dirty=JSON.stringify(cover)!==JSON.stringify(savedCover);
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");

  useEffect(()=>{
    const previous=document.title;
    const nextTitle=fileName||"Happy Express Travel - Itinerary";
    const applyPrintTitle=()=>{document.title=nextTitle;};
    document.title=nextTitle;
    window.addEventListener("beforeprint",applyPrintTitle);
    return ()=>{
      window.removeEventListener("beforeprint",applyPrintTitle);
      document.title=previous;
    };
  },[fileName]);

  const currentPosition=cover?.position||"center";
  const currentOverlay=cover?.overlay||"standard";
  const currentBrightness=Math.min(130,Math.max(70,Number(cover?.brightness)||100));
  const hasManual=Boolean(cover?.url);
  const statusText=message||(dirty?t("Unsaved cover changes","封面尚未保存"):
    hasManual?t("Cover saved","封面已保存"):autoCoverUrl?t("Auto cover","自动封面"):t("Brand fallback","品牌背景"));

  useEffect(()=>{
    const guard=(event:BeforeUnloadEvent)=>{
      if(!dirty&&!saving) return;
      event.preventDefault();
      event.returnValue="";
    };
    window.addEventListener("beforeunload",guard);
    return ()=>window.removeEventListener("beforeunload",guard);
  },[dirty,saving]);

  function updatePreview(next:CoverImage|null){
    const source=document.getElementById("itinerary-print-source");
    const media=source?.querySelector<HTMLDivElement>("#itinerary-cover-media")||null;
    const root=source?.querySelector<HTMLElement>("#itinerary-cover")||null;
    if(media){
      const url=next?.url||autoCoverUrl||"";
      media.style.backgroundImage=url?"url(\""+url.replace(/"/g,"%22")+"\")":"";
      media.style.backgroundPosition=next?.position||"center";
      media.style.filter="brightness("+String(Math.min(130,Math.max(70,Number(next?.brightness)||100))/100)+")";
    }
    if(root){
      root.dataset.overlay=next?.overlay||"standard";
      root.dataset.hasCoverImage=next?.url||autoCoverUrl?"true":"false";
    }
    window.dispatchEvent(new Event("itinerary-preview-refresh"));
  }

  async function persistCover(next:CoverImage|null){
    const res=await fetch("/api/internal-itineraries",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({id:itineraryId,action:"save_cover",coverImage:next})
    });
    const data=await res.json().catch(()=>({}));
    if(!res.ok||!data?.ok) throw new Error(data?.error||t("Unable to save cover.","无法保存封面。"));
  }

  function changeCover(next:CoverImage|null){
    setCover(next);
    updatePreview(next);
    setMessage("");
  }

  async function saveCover(next:CoverImage|null=cover,refresh=true):Promise<boolean>{
    if(JSON.stringify(next)===JSON.stringify(savedCover)) return true;
    setSaving(true);setMessage(t("Saving cover...","正在保存封面..."));
    try{
      await persistCover(next);
      setSavedCover(next);
      setMessage(next?t("Cover saved","封面已保存"):t("Auto cover restored","已恢复自动封面"));
      if(refresh) router.refresh();
      return true;
    }catch(error:any){
      // Retain the draft so a failed request can be retried without uploading again.
      setMessage(error?.message||t("Unable to save cover.","无法保存封面。"));
      return false;
    }finally{setSaving(false);}
  }

  async function uploadCover(file:File|null){
    if(!file) return;
    setSaving(true); setMessage(t("Uploading cover...","正在上传封面..."));
    try{
      const form=new FormData();
      form.set("action","upload");
      form.set("file",file);
      const res=await fetch("/api/internal-itinerary-images",{method:"POST",body:form});
      const data=await res.json().catch(()=>({}));
      if(!res.ok||!data?.ok) throw new Error(data?.error||t("Unable to upload cover.","无法上传封面。"));

      const next:CoverImage={
        path:data.path||"",
        url:data.url||"",
        name:data.name||file.name,
        position:cover?.position||"center",
        overlay:cover?.overlay||"standard",
        brightness:Math.min(130,Math.max(70,Number(cover?.brightness)||100))
      };
      if(!next.path||!next.url) throw new Error(t("Upload did not return a cover image.","上传未返回封面图片。"));
      changeCover(next);
      // Uploads still save automatically; visual adjustments can be saved together.
      await saveCover(next);
      // A duplicate itinerary may reference this same stored image. Never
      // delete a previously used image when replacing or removing a cover.
    }catch(error:any){
      setMessage(error?.message||t("Unable to save cover.","无法保存封面。"));
    }finally{setSaving(false);}
  }

  function patchCover(patch:Partial<CoverImage>){
    if(!cover) return;
    changeCover({...cover,...patch});
  }

  async function removeCover(){
    if(!cover) return;
    changeCover(null);
    await saveCover(null);
  }

  async function backToEditor(){
    if(saving) return;
    if(dirty&&!await saveCover(cover,false)) return;
    router.back();
  }

  async function selectPdfStyle(next:Props["pdfStyle"]){
    if(saving||next===pdfStyle) return;
    if(dirty&&!await saveCover(cover,false)) return;
    const params=new URLSearchParams(window.location.search);
    if(next==="basic") params.delete("pdfStyle");
    else params.set("pdfStyle",next);
    const query=params.toString();
    router.replace(pathname+(query?"?"+query:""),{scroll:false});
  }

  const styleOptions:Array<{id:Props["pdfStyle"];en:string;zh:string;status:"locked"|"draft"}>=[
    {id:"basic",en:"Basic",zh:"基础版",status:"locked"},
    {id:"concept-a",en:"Concept A",zh:"方案 A",status:"draft"},
    {id:"concept-b",en:"Concept B",zh:"方案 B",status:"draft"},
    {id:"concept-c",en:"Concept C",zh:"方案 C",status:"draft"}
  ];

  async function printWithFoundationName(){
    if(saving) return;
    if(dirty&&!await saveCover(cover,false)) return;
    updatePreview(cover);
    const nextTitle=fileName||"Happy Express Travel - Itinerary";
    document.title=nextTitle;
    const restoreTitle=()=>{
      // Keep export page title aligned with the PDF naming foundation after printing.
      document.title=nextTitle;
      window.removeEventListener("afterprint",restoreTitle);
    };
    window.addEventListener("afterprint",restoreTitle);
    requestAnimationFrame(()=>{
      document.title=nextTitle;
      requestAnimationFrame(()=>window.print());
    });
  }

  return <div className="itinerary-export-toolbar-wrap no-print">
    <div className="itinerary-export-toolbar">
      <button className="btn" type="button" disabled={saving} onClick={()=>void backToEditor()}>{t("‹ Back","‹ 返回")}</button>
      <div className="itinerary-export-toolbar-copy">
        <strong>{t("Customer PDF Preview","顾客 PDF 预览")}</strong>
        <span>{t("Review the cover, pagination and images before printing.","打印前可直接调整封面并检查分页与图片。")}</span>
      </div>
      <button
        className="btn primary"
        type="button"
        disabled={saving}
        onClick={()=>void printWithFoundationName()}
      >{saving?t("Saving...","保存中..."):t("Print / Save PDF","打印 / 保存 PDF")}</button>
    </div>

    <div className="itinerary-export-style-row">
      <div className="itinerary-export-style-copy">
        <strong>{t("PDF Style","PDF 版式")}</strong>
        <span>{t("Basic is locked. Concepts A–C are reserved for visual design trials.","基础版已锁定；方案 A–C 用于接下来的视觉设计测试。")}</span>
      </div>
      <div className="itinerary-export-style-switch" role="tablist" aria-label={t("PDF style","PDF 版式")}>
        {styleOptions.map(option=><button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={pdfStyle===option.id}
          className={"itinerary-export-style-option "+(pdfStyle===option.id?"active":"")}
          disabled={saving}
          onClick={()=>void selectPdfStyle(option.id)}
        >
          <span>{t(option.en,option.zh)}</span>
          <small>{option.status==="locked"?t("Locked","已锁定"):t("Draft","草稿")}</small>
        </button>)}
      </div>
    </div>

    <div className="itinerary-export-cover-controls" style={{flexWrap:"wrap"}}>
      <div className="itinerary-export-cover-status">
        <strong>{t("Hero Cover","封面图片")}</strong>
        <span role="status" aria-live="polite">{statusText}</span>
      </div>

      <label className={"btn itinerary-export-cover-upload "+(saving?"disabled":"")}>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          disabled={saving}
          onChange={e=>{const file=e.target.files?.[0]||null;void uploadCover(file);e.currentTarget.value="";}}
        />
        {hasManual?t("Replace Image","更换图片"):t("Upload Cover","上传封面")}
      </label>

      <label className="itinerary-export-cover-select">
        <span>{t("Position","位置")}</span>
        <select value={currentPosition} disabled={!hasManual||saving} onChange={e=>patchCover({position:e.target.value as CoverImage["position"]})}>
          <option value="left">{t("Left","左")}</option>
          <option value="center">{t("Center","中")}</option>
          <option value="right">{t("Right","右")}</option>
        </select>
      </label>

      <label className="itinerary-export-cover-brightness">
        <span>{t("Brightness","亮度")} <b>{currentBrightness}%</b></span>
        <input
          type="range"
          min="70"
          max="130"
          step="5"
          value={currentBrightness}
          disabled={!hasManual||saving}
          onChange={e=>patchCover({brightness:Number(e.target.value)})}
          aria-label={t("Hero cover brightness","封面背景亮度")}
        />
      </label>
      <label className="itinerary-export-cover-select">
        <span>{t("Overlay","遮罩")}</span>
        <select value={currentOverlay} disabled={!hasManual||saving} onChange={e=>patchCover({overlay:e.target.value as CoverImage["overlay"]})}>
          <option value="light">{t("Light","浅")}</option>
          <option value="standard">{t("Standard","标准")}</option>
          <option value="strong">{t("Strong","深")}</option>
        </select>
      </label>

      <button className="btn primary" type="button" disabled={saving||!dirty} onClick={()=>void saveCover()}>{t("Save Cover","保存封面")}</button>
      {dirty&&<button className="btn" type="button" disabled={saving} onClick={()=>changeCover(savedCover)}>{t("Discard Changes","撤销修改")}</button>}
      {hasManual&&<button className="btn itinerary-export-cover-remove" type="button" disabled={saving} onClick={()=>void removeCover()}>{t("Remove","移除")}</button>}
    </div>
  </div>;
}
