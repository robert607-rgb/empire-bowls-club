"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import styles from "./portal-workspace.module.css";

type Role = "member" | "admin";
type Tool<Id extends string> = readonly [id: Id, label: string, count?: number];

const memberGroups = [
  ["Play & book", ["booking", "bookings", "rinkbooking", "competitions", "availability", "signups", "players", "unavailability", "myunavailability", "teams", "team", "teamsheets", "leaguetables", "coaches"]],
  ["Club information", ["directory", "documents", "updates", "notices", "clubhouse", "usefullinks"]],
] as const;

const adminGroups = [
  ["Members & access", ["members", "memberdirectory", "officers", "committee", "permissions", "adminaccess", "admins"]],
  ["Bowls", ["competitions", "fixtures", "teams", "teamsheets", "booking", "bookings", "rinkbooking", "signups", "playersignups", "availability", "results", "coaches", "champions"]],
  ["Public website", ["news", "gallery", "sponsors", "events", "socialevents"]],
  ["Member information", ["documents", "notices", "clubhouse", "clubinformation", "facilityhire", "usefullinks"]],
] as const;

export function PortalWorkspace<Id extends string>({ role, tools, active, choose, children }: {
  role: Role;
  tools: readonly Tool<Id>[];
  active?: Id;
  choose: (id: Id) => void | false;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const menuLabel = role === "admin" ? "Admin sections" : "Member sections";
  const current = tools.find(([id]) => id === active);
  const definitions: readonly (readonly [string, readonly string[]])[] = role === "admin" ? adminGroups : memberGroups;
  const other: Tool<Id>[] = [];
  const groups = new Map<string, Tool<Id>[]>(definitions.map(([name]) => [name, []]));

  for (const tool of tools) {
    const key = tool[0].toLowerCase().replace(/[^a-z0-9]/g, "");
    const group = definitions.find(([, ids]) => ids.some(id => id === key));
    (groups.get(group?.[0] ?? "") ?? other).push(tool);
  }
  if (other.length) groups.set("Other tools", other);

  function select(id: Id) {
    if (choose(id) === false) return;
    setOpen(false);
    requestAnimationFrame(() => {
      const content = panel.current;
      if (content && !content.contains(document.activeElement)) content.focus();
    });
  }

  return (
    <div className={tools.length ? styles.layout : undefined}>
      {tools.length > 0 && (
        <div className={styles.navigation} onKeyDown={event => {
          if (event.key !== "Escape" || !open || !toggle.current?.getClientRects().length) return;
          event.preventDefault();
          setOpen(false);
          toggle.current.focus();
        }}>
          <button ref={toggle} type="button" className={styles.toggle} aria-controls={menuId}
            aria-expanded={open} onClick={() => setOpen(value => !value)}>
            <span><span className={styles.label}>{menuLabel}</span><strong>{current?.[1]}</strong></span>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="m5 7.5 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8"/>
            </svg>
          </button>
          <nav id={menuId} className={styles.tools} data-open={open}
            aria-label={role === "admin" ? "Admin tools" : "Member tools"}>
            {[...groups].map(([name, entries]) => entries.length > 0 && (
              <div key={name} className={styles.group} role="group" aria-label={name}>
                <p className={styles.label}>{name}</p>
                {entries.map(([id, label, count]) => (
                  <button type="button" key={id} aria-current={current?.[0] === id ? "true" : undefined}
                    onClick={() => select(id)}>
                    <span>{label}</span>{typeof count === "number" && <b>{count}</b>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </div>
      )}
      <div ref={panel} className={styles.panel} role="region" tabIndex={-1} aria-label={current?.[1] ?? "Club tools"}>
        {children}
      </div>
    </div>
  );
}
