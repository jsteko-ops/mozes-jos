import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { nutritionAccess, validDocumentId } from "@/lib/server/nutritionAccess";
import { parseWorkoutSession } from "@/lib/workoutSessions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ clientId: string; workoutId: string }> };

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function workoutRef(clientId: string, workoutId: string) {
  return adminDb.collection("clients").doc(clientId).collection("workouts").doc(workoutId);
}

export async function GET(request: Request, { params }: Context) {
  try {
    const { clientId, workoutId } = await params;
    if (!validDocumentId(workoutId)) return reply({ error: "Neispravan ID plana." }, 400);
    const access = await nutritionAccess(request, clientId, false);
    if (access.ok === false) return reply({ error: access.error }, access.status);

    const ref = workoutRef(clientId, workoutId);
    if (!(await ref.get()).exists) return reply({ error: "Plan nije pronađen." }, 404);
    const snapshot = await ref.collection("sessions").orderBy("recordedAt", "desc").limit(20).get();
    const sessions = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        recordedAt: data.recordedAt?.toDate().toISOString() ?? null,
        sets: data.sets,
      };
    });
    return reply({ sessions });
  } catch (error) {
    console.error("Workout sessions GET:", error);
    return reply({ error: "Odrađene treninge nije moguće učitati." }, 500);
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { clientId, workoutId } = await params;
    if (!validDocumentId(workoutId)) return reply({ error: "Neispravan ID plana." }, 400);
    const access = await nutritionAccess(request, clientId, false);
    if (access.ok === false) return reply({ error: access.error }, access.status);
    if (access.role !== "client" || access.uid !== clientId) {
      return reply({ error: "Samo klijent može evidentirati vlastiti trening." }, 403);
    }
    const input = parseWorkoutSession(await request.json().catch(() => null));
    if (!input) return reply({ error: "Provjeri nazive vježbi, ponavljanja i težine." }, 400);

    const ref = workoutRef(clientId, workoutId);
    const session = ref.collection("sessions").doc(input.submissionId);
    const status = await adminDb.runTransaction(async (transaction) => {
      if (!(await transaction.get(ref)).exists) return 404;
      const existing = await transaction.get(session);
      if (existing.exists) {
        const saved = existing.data()?.sets;
        const sameSets = Array.isArray(saved) && saved.length === input.sets.length &&
          input.sets.every((set, index) => {
            const previous = saved[index];
            return previous?.exercise === set.exercise && previous.reps === set.reps &&
              previous.weightKg === set.weightKg;
          });
        return sameSets ? 200 : 409;
      }
      transaction.create(session, { sets: input.sets, recordedAt: FieldValue.serverTimestamp() });
      transaction.update(ref, { lastSessionAt: FieldValue.serverTimestamp() });
      return 201;
    });
    if (status === 404) return reply({ error: "Plan nije pronađen." }, 404);
    if (status === 409) return reply({ error: "Ovaj je unos već spremljen s drugim podacima." }, 409);
    return reply({ id: input.submissionId }, status);
  } catch (error) {
    console.error("Workout sessions POST:", error);
    return reply({ error: "Trening nije moguće spremiti. Pokušaj ponovno." }, 500);
  }
}
