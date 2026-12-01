export type WorkoutSet = {
  exercise: string;
  reps: number;
  weightKg: number | null;
};

export type WorkoutSession = {
  id: string;
  recordedAt: string | null;
  sets: WorkoutSet[];
};

export const MAX_WORKOUT_SETS = 40;

export function parseWorkoutSession(input: unknown) {
  if (!input || typeof input !== "object") return null;
  const { submissionId, sets } = input as Record<string, unknown>;
  if (typeof submissionId !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(submissionId) ||
      !Array.isArray(sets) || sets.length < 1 || sets.length > MAX_WORKOUT_SETS) {
    return null;
  }

  const parsed: WorkoutSet[] = [];
  for (const set of sets) {
    if (!set || typeof set !== "object") return null;
    const exercise = typeof set.exercise === "string" ? set.exercise.trim() : "";
    const { reps, weightKg } = set;
    if (!exercise || exercise.length > 120 ||
        typeof reps !== "number" || !Number.isInteger(reps) || reps < 1 || reps > 999 ||
        (weightKg !== null &&
          (typeof weightKg !== "number" || !Number.isFinite(weightKg) || weightKg < 0 || weightKg > 2000))) {
      return null;
    }
    parsed.push({ exercise, reps, weightKg });
  }
  return { submissionId, sets: parsed };
}
