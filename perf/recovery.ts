// The numbers of a reliability experiment, from the probe's timeline. Pure, unit tested.

export type Check = { ok: boolean; status: number; ms: number; error?: string };
export type Tick = { at: number; health: Check; page: Check };
export type Save = { at: number; value: string; result: "saved" | "refused" | "signed_out" | "error" };

export const GREEN_STREAK = 3;
const green = (tick: Tick) => tick.health.ok && tick.page.ok;
const label = (check: Check) => check.error ?? String(check.status);

export function recovery(ticks: Tick[]) {
  const firstBad = ticks.findIndex(tick => !green(tick));
  const up = ticks.filter(green).length;
  const errors: Record<string, number> = {};
  for (const tick of ticks) if (!tick.page.ok) errors[label(tick.page)] = (errors[label(tick.page)] ?? 0) + 1;
  const base = { ticks: ticks.length, availability: ticks.length ? up / ticks.length : 0, pageErrors: errors };
  if (firstBad === -1) return { ...base, startedAt: null, detectSeconds: null, recoverSeconds: null, recoveredAt: null };
  // The failure began between the last good probe and the first bad one, so detection is counted from the last good one:
  // the longest it can have taken.
  const startedAt = ticks[Math.max(0, firstBad - 1)].at;
  const detected = ticks.findIndex((tick, index) => index >= firstBad && !tick.health.ok);
  const back = ticks.findIndex((_, index) => index > firstBad && index + GREEN_STREAK <= ticks.length && ticks.slice(index, index + GREEN_STREAK).every(green)
    && !ticks.slice(index + GREEN_STREAK).some(tick => !green(tick)));
  return {
    ...base, startedAt,
    detectSeconds: detected === -1 ? null : (ticks[detected].at - startedAt) / 1000,
    recoverSeconds: back === -1 ? null : (ticks[back].at - startedAt) / 1000,
    recoveredAt: back === -1 ? null : ticks[back].at,
  };
}

// After the experiment the stored answer must be the last one the app said it saved, or a later one it could not confirm.
export function dataSafety(saves: Save[], stored: string | null) {
  const lastSaved = saves.findLastIndex(save => save.result === "saved");
  const allowed = new Set([...(lastSaved === -1 ? [] : [saves[lastSaved].value]), ...saves.slice(lastSaved + 1).map(save => save.value)]);
  const counts = { saved: 0, refused: 0, signed_out: 0, error: 0 };
  for (const save of saves) counts[save.result]++;
  return { ...counts, intact: lastSaved === -1 || (stored !== null && allowed.has(stored)) };
}
