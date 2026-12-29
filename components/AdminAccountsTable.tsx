"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { setPlanAction } from "@/app/admin/accounts/actions";
import type { AccountPlan } from "@/lib/account-plans";
import { ADMIN_ACCOUNT_PLANS, ADMIN_ACCOUNT_LABELS, isAdminAccountPlan } from "@/lib/admin-account-plans";
import type { AdminAccountSummary } from "@/lib/account-store";

const inputClass = "w-full rounded-md border border-[var(--gold-light)] bg-white px-2 py-1.5 text-sm text-[var(--navy)] shadow-sm focus:border-[var(--gold)] focus:outline-none focus:ring-2 focus:ring-[var(--gold-light)]";

function fmtDate(value?: string) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) : "—";
}

function PlanCell({ account, plan }: { account: string; plan: AccountPlan }) {
  const [state, act, pending] = useActionState(setPlanAction, null);
  const [choice, setChoice] = useState(plan);
  return (
    <form action={act} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="account" value={account} />
      <select
        name="plan"
        value={choice}
        disabled={pending}
        aria-label={`Plan for ${account}`}
        onChange={(e) => setChoice(e.target.value as AccountPlan)}
        className="min-h-11 rounded-md border border-[var(--gold-light)] bg-white px-2 py-1 text-xs text-[var(--navy)] focus:border-[var(--gold)] focus:outline-none disabled:opacity-50"
      >
        {!isAdminAccountPlan(plan) && <option value={plan} disabled>{ADMIN_ACCOUNT_LABELS[plan]}</option>}
        {ADMIN_ACCOUNT_PLANS.map((option) => (
          <option key={option} value={option}>
            {ADMIN_ACCOUNT_LABELS[option]}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending || choice === plan} className="min-h-11 rounded-md border px-3 text-xs font-semibold disabled:opacity-50">{pending ? "Saving…" : "Save plan"}</button>
      {state && <p role="status" className={`text-xs ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.message}</p>}
    </form>
  );
}

export default function AdminAccountsTable({ accounts }: { accounts: AdminAccountSummary[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function startEdit(a: AdminAccountSummary) {
    setEditing(a.email);
    setForm({ name: a.name ?? "", email: a.email, phone: a.phone ?? "" });
    setError(null);
  }

  async function save(originalEmail: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
    const res = await fetch("/api/admin/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: originalEmail, newEmail: form.email, name: form.name, phone: form.phone }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Could not save.");
      return;
    }
    setEditing(null);
    router.refresh();
    } catch {
      setError("Could not save. Your changes are still here. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
      {accounts.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-stone-600">No accounts match this search.</p>}
      {accounts.map((a) => (
        <article key={a.email} className="rounded-xl border border-[var(--gold-light)] bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-semibold text-[var(--navy)]">{a.name || "Unnamed traveler"}{a.isTest ? <span className="ml-2 rounded bg-stone-200 px-2 py-0.5 align-middle text-xs font-bold uppercase tracking-wide text-stone-700">QA test</span> : null}</h3>
              <a href={`mailto:${a.email}`} className="break-all text-sm underline decoration-[var(--gold)] underline-offset-2">{a.email}</a>
              <p className="mt-1 text-xs text-stone-600">Joined {fmtDate(a.createdAt)} · {a.verifiedAt ? "Email verified" : "Email not verified"}</p>
            </div>
            <div className="rounded-lg bg-[var(--cream-deep)] px-3 py-2 text-center text-[var(--navy)]">
              <p className="text-xl font-semibold tabular-nums">{a.itineraryCount} / 2</p>
              <p className="text-xs">Saved itineraries</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
            <PlanCell key={`${a.email}:${a.plan}`} account={a.email} plan={a.plan} />
            {a.phone && <a href={`tel:${a.phone.replace(/[^+\d]/g, "")}`} className="text-sm underline">{a.phone}</a>}
            <button type="button" onClick={() => editing === a.email ? setEditing(null) : startEdit(a)} className="min-h-11 rounded-md border border-[var(--gold)] px-3 text-sm font-semibold text-[var(--navy)]">{editing === a.email ? "Close" : "Edit details"}</button>
          </div>
          {editing === a.email && <div className="mt-4 grid gap-3 rounded-lg bg-[var(--cream-deep)] p-3 sm:grid-cols-3">
            <label className="text-sm">Name<input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="text-sm">Email<input type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label className="text-sm">Phone<input type="tel" className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <div className="flex gap-3 sm:col-span-3"><button type="button" disabled={busy} onClick={() => save(a.email)} className="min-h-11 rounded-md bg-[var(--navy)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save details"}</button><button type="button" disabled={busy} onClick={() => { setEditing(null); setError(null); }} className="min-h-11 px-3 text-sm underline">Cancel</button></div>
          </div>}
        </article>
      ))}
    </div>
  );
}
