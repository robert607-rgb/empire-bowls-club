"use client";

import { useEffect, useState } from "react";

export function RinkMaintenance({rinks,sessions,closed,occupied,update,buttonClass}: {
  rinks:number[];
  sessions:{value:string;label:string}[];
  closed:(rink:number,slot:string)=>boolean;
  occupied:(rink:number,slot:string)=>boolean;
  update:(rink:number,slot:string,closed:boolean)=>Promise<void>;
  buttonClass?:string;
}) {
  const [rink,setRink]=useState(1);
  const [slot,setSlot]=useState("");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<{text:string;error?:boolean}>();
  const currentSlot=sessions.some(session=>session.value===slot)?slot:sessions[0]?.value||"";
  const closedNow=closed(rink,currentSlot);
  const booked=occupied(rink,currentSlot);
  useEffect(()=>{setResult(undefined);},[rink,slot]);
  return <details>
    <summary>Green maintenance</summary>
    <form onSubmit={async event=>{
      event.preventDefault();
      if (!currentSlot||busy||booked&&!closedNow) return;
      setBusy(true);
      setResult(undefined);
      try {
        await update(rink,currentSlot,!closedNow);
        setResult({text:closedNow?"The selected slot is open.":"The selected slot is closed for maintenance."});
      } catch(error) {
        setResult({text:error instanceof Error?error.message:"Unable to update the selected slot.",error:true});
      } finally {
        setBusy(false);
      }
    }}>
      <div style={{display:"flex",flexWrap:"wrap",gap:".5rem"}}>
        <label>Rink <select value={rink} disabled={busy} onChange={event=>setRink(Number(event.target.value))}>{rinks.map(value=><option key={value}>{value}</option>)}</select></label>
        <label>Session <select value={currentSlot} disabled={busy} onChange={event=>setSlot(event.target.value)}>{sessions.map(session=><option key={session.value} value={session.value}>{session.label}</option>)}</select></label>
      </div>
      <p>{closedNow?"Closed for maintenance":booked?"Occupied. Cancel the booking before closing the slot.":"Open for bookings"}</p>
      <button type="submit" className={buttonClass} disabled={busy||!currentSlot||booked&&!closedNow}>
        {busy?"Saving…":closedNow?"Reopen slot":"Block slot for maintenance"}
      </button>
      {result&&<p role={result.error?"alert":"status"}>{result.text}</p>}
    </form>
  </details>;
}
