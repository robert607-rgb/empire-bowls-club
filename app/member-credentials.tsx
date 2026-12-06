"use client";

import { type FormEvent, useState } from "react";
import { memberHandover, type MemberHandover } from "../lib/empire-member-handover";
import { recoveryReasons } from "../lib/empire-membership";

export function MemberHandoverActions({ member }: { member: MemberHandover }) {
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);
  const handover = memberHandover(member);
  if (!handover) return null;
  async function copyDetails(body: string) {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      setShowDetails(true);
    }
  }
  return <>
    {handover.mailto && <a className="outline" href={handover.mailto}>Send Welcome Email</a>}
    <button type="button" aria-expanded={showDetails} onClick={() => setShowDetails(!showDetails)}>Handover details</button>
    {showDetails && <div className="empire-handover-details">
      {!handover.mailto && <p>Share these sign-in details with the member privately.</p>}
      <label>Sign-in details<textarea rows={8} readOnly value={handover.body} onFocus={(event) => event.currentTarget.select()} /></label>
      <button type="button" onClick={() => void copyDetails(handover.body)}>Copy sign-in details</button>
      <span role="status">{copied ? "Sign-in details copied." : ""}</span>
    </div>}
  </>;
}

export function MemberRecovery({ onRecovered }: { onRecovered: () => void }) {
  const [members, setMembers] = useState<{ id: number; name: string }[] | null>(null);
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState<{ name: string; code: string } | null>(null);
  const [pending, setPending] = useState(false);
  async function loadMembers() {
    setError("");
    try {
      const response = await fetch("/api/empire/member-recovery", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setMembers(data.members);
    } catch {
      setError("We could not load accounts for credential recovery.");
    }
  }
  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setRecovered(null);
    setError("");
    try {
      const memberId = Number(data.get("memberId"));
      const response = await fetch("/api/empire/member-recovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ memberId, reason: data.get("reason"), confirm: data.get("confirm") === "on" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      const name = members?.find((member) => member.id === memberId)?.name ?? "Member";
      setRecovered({ name, code: result.loginCode });
      form.reset();
      onRecovered();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We could not recover that credential.");
    } finally {
      setPending(false);
    }
  }
  return <details className="admin-card" onToggle={(event) => {
    if (event.currentTarget.open) void loadMembers();
    else setRecovered(null);
  }}>
    <summary className="admin-disclosure">Member credential recovery</summary>
    <p>Use this process when a member reports a lost code or the current code cannot be displayed. Recovery ends that member’s existing sessions and records the date and reason.</p>
    {members?.length ? <form onSubmit={recover}>
      <label>Member<select name="memberId" required defaultValue=""><option value="">Choose a member</option>{members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label>
      <label>Reason<select name="reason" required defaultValue=""><option value="">Choose a reason</option>{Object.entries(recoveryReasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label><input type="checkbox" name="confirm" required /> Replace the current code and end existing sessions</label>
      <button className="primary" type="submit" disabled={pending}>{pending ? "Recovering…" : "Issue replacement code"}</button>
    </form> : members && <p>No active member accounts found.</p>}
    {recovered && <p role="status">Share {recovered.name}’s new code privately. <strong>{recovered.code}</strong></p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
