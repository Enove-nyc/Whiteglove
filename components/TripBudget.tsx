"use client";

import { useState } from "react";
import { BUDGET_CURRENCIES, budgetTotals, normalizeTripBudget, type TripExpense } from "@/data/trip-budget";

export default function TripBudget({ rows, onChange }: {rows: TripExpense[]; onChange?: (rows: TripExpense[]) => void}) {
  const [label, setLabel] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [estimated, setEstimated] = useState("");
  const [actual, setActual] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const list = normalizeTripBudget(rows);
  const format = (value: number, code: string) => new Intl.NumberFormat(undefined,{style:"currency", currency:code}).format(value);
  const input = "min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base";
  function reset() { setLabel(""); setEstimated(""); setActual(""); setEditing(null); }
  return <details id="trip-budget" className="scroll-mt-28 rounded-xl border border-slate-200 bg-white">
    <summary className="cursor-pointer p-4 font-bold text-[#15204A]">Trip budget{list.length ? " · " + list.length + " expenses" : ""}</summary>
    <div className="space-y-4 border-t border-slate-100 p-4">
      <p className="text-sm text-slate-600">Record estimates and actual expenses in their original currencies. Totals are not converted. {onChange ? "These entries are included in shared itineraries; do not add private payment details." : "The organizer manages this shared trip budget."}</p>
      {budgetTotals(list).map(total => <div key={total.currency} className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-sm"><div><p className="text-slate-600">Estimated · {total.currency}</p><strong>{format(total.estimated,total.currency)}</strong></div><div><p className="text-slate-600">Actual · {total.currency}</p><strong>{format(total.actual,total.currency)}</strong></div></div>)}
      {list.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-sm"><div><p className="font-semibold">{row.label}</p><p className="text-slate-600">{format(row.estimated,row.currency)} estimated · {format(row.actual,row.currency)} actual</p></div>{onChange && <div className="flex gap-3"><button className="min-h-11 underline" onClick={() => {setEditing(row.id);setLabel(row.label);setCurrency(row.currency);setEstimated(String(row.estimated));setActual(String(row.actual));}}>Edit</button><button className="min-h-11 text-red-800 underline" onClick={() => {onChange(list.filter(x=>x.id!==row.id));if(editing===row.id)reset();}}>Remove</button></div>}</div>)}
      {onChange && (list.length < 100 || editing) && <form className="grid gap-3 sm:grid-cols-2" onSubmit={e => {e.preventDefault();if(!label.trim())return; const row={id:editing ?? crypto.randomUUID(),label:label.trim(),currency,estimated:Number(estimated)||0,actual:Number(actual)||0};onChange(normalizeTripBudget(editing ? list.map(x=>x.id===editing?row:x):[...list,row]));reset();}}>
        <label className="text-sm font-semibold">Expense<input required maxLength={150} value={label} onChange={e=>setLabel(e.target.value)} className={input} placeholder="e.g. Hotel"/></label>
        <label className="text-sm font-semibold">Currency<select value={currency} onChange={e=>setCurrency(e.target.value)} className={input}>{BUDGET_CURRENCIES.map(c=><option key={c}>{c}</option>)}</select></label>
        <label className="text-sm font-semibold">Estimated amount<input type="number" min="0" max="100000000" step="0.01" value={estimated} onChange={e=>setEstimated(e.target.value)} className={input} placeholder="0"/></label>
        <label className="text-sm font-semibold">Actual amount<input type="number" min="0" max="100000000" step="0.01" value={actual} onChange={e=>setActual(e.target.value)} className={input} placeholder="0"/></label>
        <button type="submit" className="min-h-11 rounded-lg bg-[#15204A] px-4 font-semibold text-white">{editing ? "Save expense" : "Add expense"}</button>
        {editing && <button type="button" onClick={reset} className="min-h-11 underline">Cancel editing</button>}
      </form>}
    </div>
  </details>;
}
