"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { auth } from "@/lib/firebase";
import { MAX_WORKOUT_SETS, type WorkoutSession } from "@/lib/workoutSessions";

const emptySet = (exercise = "") => ({ exercise, reps: "", weightKg: "" });
const inputClass = "w-full min-w-0 rounded-lg border border-slate-300 px-2 py-2 text-sm";
const buttonClass = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold";

async function sessionRequest(url: string, method: "GET" | "POST", signal: AbortSignal, body?: object) {
  const user = auth.currentUser;
  if (!user) throw new Error("Prijava je potrebna.");
  const token = await user.getIdToken();
  const response = await fetch(url, {
    method,
    cache: "no-store",
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || "Podaci o treningu trenutačno nisu dostupni.");
  return result;
}

export default function WorkoutSessions({
  clientId, workoutId, canLog = false,
}: {
  clientId: string;
  workoutId: string;
  canLog?: boolean;
}) {
  const url = `/api/clients/${encodeURIComponent(clientId)}/workouts/${encodeURIComponent(workoutId)}/sessions`;
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [sets, setSets] = useState([emptySet()]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);
  const submissionId = useRef("");
  const saveRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    sessionRequest(url, "GET", controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result?.sessions)) throw new Error("Povijest treninga nije dostupna.");
        setSessions(result.sessions);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Povijest treninga nije dostupna.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, url, loadVersion]);

  useEffect(() => () => saveRequest.current?.abort(), []);

  function updateSet(index: number, field: keyof ReturnType<typeof emptySet>, value: string) {
    setSets((current) => current.map((set, i) => i === index ? { ...set, [field]: value } : set));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveRequest.current) return;
    const controller = new AbortController();
    saveRequest.current = controller;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      submissionId.current ||= crypto.randomUUID();
      await sessionRequest(url, "POST", controller.signal, {
        submissionId: submissionId.current,
        sets: sets.map((set) => ({
          exercise: set.exercise.trim(),
          reps: Number(set.reps),
          weightKg: set.weightKg.trim() === "" ? null : Number(set.weightKg.replace(",", ".")),
        })),
      });
      if (controller.signal.aborted) return;
      submissionId.current = "";
      setSets([emptySet()]);
      setNotice("Trening je spremljen.");
      setLoadVersion((version) => version + 1);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Trening nije spremljen. Pokušaj ponovno.");
      }
    } finally {
      saveRequest.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return (
    <details className="mt-4 rounded-xl border border-slate-200 p-3" onToggle={(event) => {
      setOpen(event.currentTarget.open);
      if (event.currentTarget.open) setError("");
    }}>
      <summary className="cursor-pointer font-semibold text-slate-900">Odrađeni treninzi</summary>
      <div className="mt-3 space-y-4">
        {canLog && (
          <form onSubmit={save} className="space-y-3">
            <fieldset disabled={saving} className="min-w-0 space-y-3">
              <legend className="font-semibold">Evidentiraj trening</legend>
              <p className="text-sm text-slate-600">Upiši jedan redak za svaku seriju. Za vježbu bez utega ostavi težinu praznom.</p>
              {sets.map((set, index) => (
                <fieldset key={index} className="min-w-0 rounded-lg border border-slate-200 p-2">
                  <legend className="px-1 text-sm font-semibold">Serija {index + 1}</legend>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="min-w-0 text-sm sm:col-span-2">Vježba
                      <input className={inputClass} value={set.exercise} required maxLength={120}
                        onChange={(event) => updateSet(index, "exercise", event.target.value)} />
                    </label>
                    <label className="min-w-0 text-sm">Ponavljanja
                      <input className={inputClass} type="number" inputMode="numeric" min={1} max={999} required value={set.reps}
                        onChange={(event) => updateSet(index, "reps", event.target.value)} />
                    </label>
                    <label className="min-w-0 text-sm">Težina (kg)
                      <input className={inputClass} inputMode="decimal" pattern="[0-9]+([.,][0-9]+)?" value={set.weightKg}
                        onChange={(event) => updateSet(index, "weightKg", event.target.value)} />
                    </label>
                  </div>
                  {sets.length > 1 && (
                    <button className={`${buttonClass} mt-2`} type="button" onClick={() => setSets((current) => current.filter((_, i) => i !== index))}>
                      Ukloni ovu seriju
                    </button>
                  )}
                </fieldset>
              ))}
              <div className="flex flex-wrap gap-2">
                <button className={buttonClass} type="button" disabled={sets.length >= MAX_WORKOUT_SETS}
                  onClick={() => setSets((current) => [...current, emptySet(current[current.length - 1].exercise)])}>
                  Dodaj seriju
                </button>
                <button className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white" type="submit">
                  {saving ? "Spremanje…" : "Spremi odrađeni trening"}
                </button>
              </div>
            </fieldset>
          </form>
        )}
        {notice && <p role="status" className="text-sm text-teal-800">{notice}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {loading && <p role="status" className="text-sm">Učitavanje povijesti…</p>}
        {!loading && !error && !sessions.length && <p className="text-sm">Još nema odrađenih treninga.</p>}
        {sessions.length > 0 && (
          <ol className="space-y-2">
            {sessions.map((session) => (
              <li key={session.id} className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="font-semibold">{session.recordedAt ? new Date(session.recordedAt).toLocaleString("hr-HR") : "Spremljeni trening"}</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5">
                  {session.sets.map((set, index) => (
                    <li key={index} className="break-words">
                      {set.exercise} · {set.reps} pon. · {set.weightKg === null ? "bez utega" : `${set.weightKg.toLocaleString("hr-HR")} kg`}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
