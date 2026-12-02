"use client";

import React, { useState } from "react";
import { Plus, Pencil, Trash2, X, ShieldCheck } from "lucide-react";

export type RoleCatalogue = {
  ok: boolean;
  canManage: boolean;
  builtIn: { id: string; label: string; defaultLabel: string }[];
  custom: { id: string; name: string; description: string; base: string; modules: string[]; announce: boolean; staffCount: number }[];
  bases: { id: string; label: string; note: string }[];
  modules: { key: string; label: string }[];
};

type Draft = { id?: string; name: string; description: string; base: string; modules: string[]; announce: boolean };

/** Role builder for the system owner: rename built-in roles, and create/edit/delete custom roles. */
export function RoleManager({ cat, onChange, onClose }: { cat: RoleCatalogue; onChange: (c: RoleCatalogue) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [rename, setRename] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (method: string, body: unknown) => {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/roles", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json();
      if (!r.ok || !d.ok) { setErr(d.message || "That didn't work."); return false; }
      onChange(d); return true;
    } catch { setErr("Network error."); return false; } finally { setBusy(false); }
  };

  const blank: Draft = { name: "", description: "", base: cat.bases[0]?.id || "READ_ONLY_STAFF", modules: ["DASHBOARD"], announce: false };
  const toggleModule = (k: string) => draft && setDraft({ ...draft, modules: draft.modules.includes(k) ? draft.modules.filter((m) => m !== k) : [...draft.modules, k] });
  const baseNote = cat.bases.find((b) => b.id === draft?.base)?.note;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-4">
      <div className="my-6 w-full max-w-3xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0A192F]"><ShieldCheck className="h-4 w-4 text-[#C5A059]" /> Manage system roles</h3>
          <button onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-6 p-5 text-xs">
          {err && <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-red-900">{err}</div>}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h4 className="font-bold uppercase tracking-wider text-slate-600">Custom roles</h4>
              {!draft && <button onClick={() => setDraft(blank)} className="inline-flex items-center gap-1 rounded bg-[#0A192F] px-3 py-1.5 font-semibold text-white"><Plus className="h-3.5 w-3.5" /> New role</button>}
            </div>
            {cat.custom.length === 0 && !draft && <p className="rounded border border-dashed border-slate-300 p-4 text-center text-slate-500">No custom roles yet. Create one, then pick it when adding or editing a staff member.</p>}
            <div className="space-y-2">
              {cat.custom.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-3 rounded border border-slate-200 p-3">
                  <div>
                    <div className="font-semibold text-slate-900">{r.name} <span className="ml-1 font-normal text-slate-500">· {r.staffCount} staff</span></div>
                    <div className="text-slate-500">{r.description || "No description"}</div>
                    <div className="mt-1 text-slate-600">Access level: {cat.bases.find((b) => b.id === r.base)?.label} · {r.modules.length} modules{r.announce ? " · can post announcements" : ""}</div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button onClick={() => setDraft({ id: r.id, name: r.name, description: r.description, base: r.base, modules: r.modules, announce: r.announce })} className="rounded border border-slate-300 p-1.5 hover:bg-slate-50" title="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                    <button disabled={busy} onClick={() => { if (window.confirm(`Delete the role "${r.name}"?`)) call("DELETE", { id: r.id }); }} className="rounded border border-red-300 p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50" title="Delete"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>

            {draft && (
              <div className="mt-3 space-y-3 rounded border border-[#C5A059]/50 bg-amber-50/30 p-4">
                <div className="font-bold text-[#0A192F]">{draft.id ? "Edit role" : "New role"}</div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block"><span className="mb-1 block font-semibold text-slate-600">Role name</span>
                    <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2" placeholder="e.g. Recovery Coordinator" /></label>
                  <label className="block"><span className="mb-1 block font-semibold text-slate-600">Access level</span>
                    <select value={draft.base} onChange={(e) => setDraft({ ...draft, base: e.target.value })} className="w-full rounded border border-slate-300 bg-white px-3 py-2">
                      {cat.bases.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                    </select></label>
                </div>
                {baseNote && <p className="text-slate-500">{baseNote} The role can never do more than its access level allows.</p>}
                <label className="block"><span className="mb-1 block font-semibold text-slate-600">Description (optional)</span>
                  <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-2" /></label>
                <div>
                  <span className="mb-1 block font-semibold text-slate-600">Modules this role can open</span>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {cat.modules.map((m) => (
                      <label key={m.key} className="flex items-center gap-2 rounded border border-slate-200 bg-white px-2 py-1.5">
                        <input type="checkbox" checked={draft.modules.includes(m.key)} disabled={m.key === "DASHBOARD"} onChange={() => toggleModule(m.key)} /> {m.label}
                      </label>
                    ))}
                  </div>
                </div>
                <label className="flex items-center gap-2"><input type="checkbox" checked={draft.announce} onChange={(e) => setDraft({ ...draft, announce: e.target.checked })} /> Can post announcements</label>
                <div className="flex gap-2">
                  <button disabled={busy} onClick={async () => { if (await call(draft.id ? "PATCH" : "POST", draft)) setDraft(null); }} className="rounded bg-[#0A192F] px-4 py-2 font-semibold text-white disabled:opacity-50">{draft.id ? "Save changes" : "Create role"}</button>
                  <button onClick={() => { setDraft(null); setErr(null); }} className="rounded border border-slate-300 px-4 py-2 font-semibold text-slate-700">Cancel</button>
                </div>
              </div>
            )}
          </section>

          <section>
            <h4 className="mb-1 font-bold uppercase tracking-wider text-slate-600">Built-in roles — rename</h4>
            <p className="mb-2 text-slate-500">You can change the name shown for a built-in role. Its rights stay the same, and built-in roles can&apos;t be deleted.</p>
            <div className="space-y-1.5">
              {cat.builtIn.map((b) => (
                <div key={b.id} className="flex items-center gap-2">
                  <input value={rename[b.id] ?? b.label} onChange={(e) => setRename({ ...rename, [b.id]: e.target.value })} className="w-full rounded border border-slate-300 px-3 py-1.5" />
                  <button disabled={busy || (rename[b.id] ?? b.label) === b.label} onClick={() => call("PATCH", { builtInId: b.id, name: rename[b.id] })} className="shrink-0 rounded border border-slate-300 px-3 py-1.5 font-semibold hover:bg-slate-50 disabled:opacity-40">Save</button>
                  {b.label !== b.defaultLabel && <button disabled={busy} onClick={() => { setRename({ ...rename, [b.id]: b.defaultLabel }); call("PATCH", { builtInId: b.id, name: "" }); }} className="shrink-0 text-slate-500 underline">Reset</button>}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
