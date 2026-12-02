"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";

const printStyle = `
.practical-club-report { display: none; }
@media print {
  @page practical-club-report { size: A4; margin: 0; }
  body.practical-club-print > :not(.practical-club-report) { display: none !important; }
  body.practical-club-print { margin: 0 !important; padding: 0 !important; background: white !important; }
  body.practical-club-print > .practical-club-report { display: block !important; page: practical-club-report; background: white; color: #111; padding: 12mm; font: 9pt/1.25 Arial, sans-serif; }
  .practical-club-report h1 { font: bold 18pt/1.2 Arial, sans-serif; margin: 0 0 3mm; }
  .practical-club-report h2 { font: bold 12pt/1.2 Arial, sans-serif; margin: 4mm 0 2mm; break-after: avoid; }
  .practical-club-report table { width: 100%; border-collapse: collapse; font: inherit; }
  .practical-club-report thead { display: table-header-group; }
  .practical-club-report tr { break-inside: avoid; }
  .practical-club-report th, .practical-club-report td { border: .2mm solid #777; padding: .6mm 1.4mm; text-align: left; overflow-wrap: anywhere; }
  .practical-club-scorecard { break-inside: avoid; }
  .practical-club-scorecard + .practical-club-scorecard { break-before: page; }
}
`;

export function ReportTable({ headings, rows }: { headings: string[]; rows: ReactNode[][] }) {
  return rows.length ? <table><thead><tr>{headings.map(heading => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value ?? ""}</td>)}</tr>)}</tbody></table>
    : <p>No records to print.</p>;
}

export function PrintReport({ label, buttonClass, children }: { label: string; buttonClass?: string; children: ReactNode }) {
  const [active, setActive] = useState(false);
  const closeReport = useRef<(() => void) | null>(null);
  useEffect(() => () => closeReport.current?.(), []);
  function print() {
    const body = document.body;
    if (body.classList.contains("practical-club-print")) return;
    const close = () => {
      body.classList.remove("practical-club-print");
      window.removeEventListener("afterprint", close);
      closeReport.current = null;
      setActive(false);
    };
    closeReport.current = close;
    window.addEventListener("afterprint", close, { once: true });
    flushSync(() => setActive(true));
    body.classList.add("practical-club-print");
    try {
      window.print();
    } catch (error) {
      close();
      throw error;
    }
  }
  return <>
    <button className={buttonClass} type="button" onClick={print}>{label}</button>
    {active && createPortal(<section className="practical-club-report"><style>{printStyle}</style>{children}</section>, document.body)}
  </>;
}

type PrintMember = {
  name: string;
  email?: string;
  phone?: string;
  home?: string;
  mobile?: string;
  address?: string;
};

export function printPhones(member: Pick<PrintMember, "phone" | "home" | "mobile">) {
  const seen = new Set<string>();
  return ([["Home", member.home], ["Mobile", member.mobile], ["Phone", member.phone]] as const)
    .flatMap(([label, value]) => {
      const number = value?.trim();
      if (!number) return [];
      const key = number.replace(/[^0-9+]/g, "") || number;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ label, number }];
    });
}

export function MembershipPrint({ members, buttonClass }: { members: PrintMember[]; buttonClass?: string }) {
  const [report, setReport] = useState<"names" | "contacts" | "addresses">("names");
  const title = {names: "Membership list", contacts: "Membership contact details", addresses: "Membership addresses"}[report];
  const headings = report === "contacts" ? ["Name", "Email", "Telephone"] : report === "addresses" ? ["Name", "Address"] : ["Name"];
  const rows = members.map(member => report === "contacts"
    ? [member.name, member.email, printPhones(member).map(({label, number}) => `${label} ${number}`).join(" · ")]
    : report === "addresses" ? [member.name, member.address] : [member.name]);
  return <div style={{display:"flex",flexWrap:"wrap",gap:".5rem",alignItems:"end",marginBlock:".5rem"}}>
    <label>Membership report <select value={report} onChange={event => setReport(event.target.value as typeof report)}>
      <option value="names">Names only</option><option value="contacts">Contact details</option><option value="addresses">Addresses</option>
    </select></label>
    <PrintReport label="Print membership list" buttonClass={buttonClass}>
      <h1>{title}</h1><p>{members.length} {members.length === 1 ? "member" : "members"}</p>
      <ReportTable headings={headings} rows={rows}/>
    </PrintReport>
  </div>;
}


export type PrintMatch = {
  id: string | number;
  stage: string;
  one?: string;
  two?: string;
  scoreOne?: number | null;
  scoreTwo?: number | null;
  details?: string;
  playersOne?: string[];
  playersTwo?: string[];
};

const blankEnds = Array.from({length:21},(_,index)=>[index+1,"","","",""]);

export function CompetitionPrint({title,matches,league,buttonClass}: {
  title: string;
  matches: PrintMatch[];
  league?: {heading:string; rows:ReactNode[][]}[];
  buttonClass?: string;
}) {
  const [selected,setSelected]=useState("");
  const cards=matches.filter(match=>match.one&&match.two&&(!selected||selected===String(match.id)));
  return <div style={{display:"flex",flexWrap:"wrap",gap:".5rem",alignItems:"end",marginBlock:".5rem"}}>
    <PrintReport buttonClass={buttonClass} label={league?"Print fixtures":"Print draw"}>
      <h1>{title} · {league?"League fixtures":"Knockout draw"}</h1>
      <ReportTable headings={["Round / group","Player or team A","Player or team B","Result","Date"]} rows={matches.map(match=>[
        match.stage,match.one||"Awaiting entry",match.two||"Awaiting entry",match.scoreOne==null||match.scoreTwo==null?"":`${match.scoreOne} – ${match.scoreTwo}`,match.details
      ])}/>
    </PrintReport>
    {league && <PrintReport buttonClass={buttonClass} label="Print league standings">
      <h1>{title} · League standings</h1>
      {league.map(group=><section key={group.heading}><h2>{group.heading}</h2>
        <ReportTable headings={["Player or team","Played","Won","Drawn","Lost","For","Against","Points"]} rows={group.rows}/>
      </section>)}
    </PrintReport>}
    {matches.some(match=>match.one&&match.two)&&<>
      <label>Match scorecards <select value={selected} onChange={event=>setSelected(event.target.value)}>
        <option value="">All assigned matches</option>
        {matches.filter(match=>match.one&&match.two).map(match=><option key={match.id} value={match.id}>{match.stage} · {match.one} v {match.two}</option>)}
      </select></label>
      <PrintReport buttonClass={buttonClass} label="Print competition scorecards">
        {cards.map(match=><article className="practical-club-scorecard" key={match.id}>
          <h1>{title} · Scorecard</h1><p>{[match.stage,match.details].filter(Boolean).join(" · ")}</p>
          <p>A · {match.one}{match.playersOne?.length ? ` · ${match.playersOne.join(" / ")}` : ""}</p>
          <p>B · {match.two}{match.playersTwo?.length ? ` · ${match.playersTwo.join(" / ")}` : ""}</p>
          <ReportTable headings={["End","A shots","A total","B shots","B total"]} rows={[...blankEnds,["Extra end","","","",""],["Totals","","","",""]]}/>
          <p>Player / skip A ________________________ Player / skip B ________________________</p>
        </article>)}
      </PrintReport>
    </>}
  </div>;
}


export function PhoneLinks({phone,home,mobile}: Pick<PrintMember,"phone"|"home"|"mobile">) {
  return printPhones({phone,home,mobile}).map(({label,number})=><div key={label}>
    <a href={`tel:${number.replace(/[^0-9+]/g,"")}`}>{label}: {number}</a>
  </div>);
}

const nameCollation=new Intl.Collator("en-GB",{sensitivity:"base",numeric:true});
type PersonName={name?:string;first_name?:string;firstName?:string;surname?:string;id?:number|string};

export function compareMemberNames(a:PersonName,b:PersonName,sort:"first"|"surname") {
  function keys(member:PersonName) {
    const name=member.name?.trim()||"";
    const first=member.first_name||member.firstName||name.split(/\s+/)[0]||"";
    const surname=member.surname||name.slice(first.length).trim();
    return sort==="first"?[first,surname]:[surname,first];
  }
  const [firstA,secondA]=keys(a);
  const [firstB,secondB]=keys(b);
  return nameCollation.compare(firstA,firstB)||nameCollation.compare(secondA,secondB)||nameCollation.compare(String(a.id??""),String(b.id??""));
}

export function NameOrder({value,onChange}: {value:"first"|"surname";onChange:(value:"first"|"surname")=>void}) {
  return <label>Sort by <select value={value} onChange={event=>onChange(event.target.value==="surname"?"surname":"first")}>
    <option value="first">First name</option><option value="surname">Surname</option>
  </select></label>;
}
