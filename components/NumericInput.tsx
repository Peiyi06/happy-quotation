"use client";

import {useState,type ChangeEvent,type InputHTMLAttributes} from "react";

type Props=Omit<InputHTMLAttributes<HTMLInputElement>,"type"|"value"|"defaultValue"|"onChange"|"onBlur">&{
  value:number|string|null|undefined;
  onValueChange:(value:string)=>void;
  integer?:boolean;
  strictlyPositive?:boolean;
};

/**
 * Keep the user's raw number text separate from the value used by the parent.
 * Parents still receive numeric strings (or their existing empty-value sentinel) live,
 * so calculation, dirty tracking and save payloads remain unchanged.
 */
export default function NumericInput({value,onValueChange,integer=false,strictlyPositive=false,min,max,step=integer?1:"any",inputMode=integer?"numeric":"decimal",...props}:Props){
  const [draft,setDraft]=useState<string|null>(null);
  const committed=String(value??"");

  function change(event:ChangeEvent<HTMLInputElement>){
    const input=event.currentTarget;
    const raw=input.value;
    setDraft(raw);
    // Native number inputs report an empty value for incomplete/invalid text.
    // Do not treat an incomplete decimal or exponent as a deliberate deletion.
    if(input.validity.badInput) return;
    if(raw===""){
      if(!strictlyPositive) onValueChange("");
      return;
    }
    const parsed=Number(raw);
    if(!Number.isFinite(parsed)||(strictlyPositive&&parsed<=0)) return;
    let next=integer?Math.trunc(parsed):parsed;
    if(min!==undefined) next=Math.max(Number(min),next);
    // Existing domain-specific maximum checks (such as scenario child/pax
    // mismatch) remain with the parent so their validation messages are kept.
    if(Number.isFinite(next)) onValueChange(String(next));
  }

  return <input
    {...props}
    type="number"
    inputMode={inputMode}
    min={min}
    max={max}
    step={step}
    value={draft??committed}
    onChange={change}
    onBlur={event=>{
      // Normalise only after editing. This also clears a native badInput buffer.
      event.currentTarget.value=committed;
      setDraft(null);
    }}
  />;
}
