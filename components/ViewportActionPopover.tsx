"use client";
import {useId,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";

type Props={
  label:string; title?:string; triggerContent?:ReactNode; align?: "start"|"end"; wrapperClass:string; triggerClass?:string; panelClass:string;
  scope?:string; width:number; disclosure?:boolean; closeOnAction?:boolean;
  children:(close:()=>void)=>ReactNode;
};

// Portal escapes clipped and horizontally scrollable cards without altering their layout.
export default function ViewportActionPopover({label,title,triggerContent,align="end",wrapperClass,triggerClass,panelClass,scope,width,disclosure=false,closeOnAction=false,children}:Props){
  const [open,setOpen]=useState(false);
  const [position,setPosition]=useState<{left:number;top:number;maxHeight:number;width:number}|null>(null);
  const anchor=useRef<HTMLElement|null>(null);
  const panel=useRef<HTMLDivElement>(null);
  const id=useId();
  const close=(restoreFocus=true)=>{
    setOpen(false);
    if(restoreFocus) anchor.current?.focus({preventScroll:true});
  };
  const toggle=()=>{
    if(open) close();
    else {setPosition(null);setOpen(true);}
  };
  useLayoutEffect(()=>{
    if(!open) return;
    const place=()=>{
      const trigger=anchor.current,menu=panel.current;
      if(!trigger||!menu) return;
      const rect=trigger.getBoundingClientRect();
      const vw=document.documentElement.clientWidth,vh=document.documentElement.clientHeight;
      const margin=8,gap=6;
      if(rect.bottom<=0||rect.top>=vh||rect.right<=0||rect.left>=vw){setOpen(false);return;}
      const menuWidth=Math.max(0,Math.min(width,vw-2*margin));
      // Measure at the actual constrained width, including wrapped text and borders.
      menu.style.width=menuWidth+"px";
      const naturalHeight=menu.scrollHeight+menu.offsetHeight-menu.clientHeight;
      const below=Math.max(0,vh-margin-rect.bottom-gap);
      const above=Math.max(0,rect.top-margin-gap);
      const upward=naturalHeight>below&&above>below;
      const maxHeight=upward?above:below;
      const height=Math.min(naturalHeight,maxHeight);
      const left=Math.max(margin,Math.min(align==="start"?rect.left:rect.right-menuWidth,vw-margin-menuWidth));
      const top=upward?rect.top-gap-height:rect.bottom+gap;
      setPosition({left,top,maxHeight,width:menuWidth});
    };
    const outside=(target:EventTarget|null)=>target instanceof Node&&!anchor.current?.contains(target)&&!panel.current?.contains(target);
    const pointer=(e:PointerEvent)=>{if(outside(e.target))setOpen(false);};
    const focus=(e:FocusEvent)=>{if(outside(e.target))setOpen(false);};
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape"){e.preventDefault();setOpen(false);anchor.current?.focus({preventScroll:true});}};
    const scroll=(e:Event)=>{if(e.target instanceof Node&&panel.current?.contains(e.target))return;setOpen(false);};
    place();
    window.addEventListener("resize",place);
    window.addEventListener("scroll",scroll,true);
    document.addEventListener("pointerdown",pointer);
    document.addEventListener("focusin",focus);
    document.addEventListener("keydown",key);
    return ()=>{
      window.removeEventListener("resize",place);
      window.removeEventListener("scroll",scroll,true);
      document.removeEventListener("pointerdown",pointer);
      document.removeEventListener("focusin",focus);
      document.removeEventListener("keydown",key);
    };
  },[open,width,align]);
  const positioned=position!==null;
  useLayoutEffect(()=>{
    if(open&&positioned)panel.current?.focus({preventScroll:true});
  },[open,positioned]);
  const content=open&&typeof document!=="undefined"?createPortal(
    <div className="no-print" style={{position:"fixed",inset:0,zIndex:1000,pointerEvents:"none"}}>
      <div className={scope} style={{display:"contents"}}>
        <div ref={panel} id={id} className={panelClass} role="group" aria-label={label} tabIndex={-1}
          style={{position:"absolute",right:"auto",left:position?.left??0,top:position?.top??0,width:position?.width??width,minWidth:0,boxSizing:"border-box",maxHeight:position?.maxHeight??"calc(100vh - 16px)",overflowY:"auto",overscrollBehavior:"contain",visibility:position?"visible":"hidden",pointerEvents:"auto",outline:"none"}}
          onClick={event=>{if(closeOnAction&&event.target instanceof Element&&event.target.closest("button:not(:disabled)"))close();}}>
          {children(()=>close())}
        </div>
      </div>
    </div>,document.body):null;
  const common={"aria-label":label,"aria-expanded":open,"aria-controls":open?id:undefined,title};
  return disclosure?<details className={wrapperClass} open={open}>
    <summary ref={node=>{anchor.current=node;}} {...common} onClick={e=>{e.preventDefault();toggle();}}>•••</summary>
    {content}
  </details>:<div className={wrapperClass}>
    <button ref={node=>{anchor.current=node;}} {...common} className={triggerClass} type="button" onClick={toggle}>{triggerContent??"•••"}</button>
    {content}
  </div>;
}
