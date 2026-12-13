import type { RecurringScheduleDay } from "@/lib/types";

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || "").trim());
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutes12h(totalMins: number): string {
  const normalized = ((totalMins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 > 12 ? h24 - 12 : h24 === 0 ? 12 : h24;
  return `${h12}:${String(mins).padStart(2, "0")} ${ampm}`;
}

export function validateWeeklySchedule(schedule: unknown): RecurringScheduleDay[] {
  if (!Array.isArray(schedule) || schedule.length === 0) {
    throw new Error("Weekly schedule array is required.");
  }

  const seenDays = new Set<number>();
  const validated: RecurringScheduleDay[] = [];

  for (const raw of schedule) {
    if (!raw || typeof raw !== "object") {
      throw new Error("Invalid day entry in weekly schedule.");
    }
    const day = raw as Record<string, unknown>;
    const dayOfWeek = Number(day.dayOfWeek);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
      throw new Error("Invalid dayOfWeek (must be 0 through 6).");
    }
    if (seenDays.has(dayOfWeek)) {
      throw new Error(`Duplicate schedule entry for day ${dayOfWeek}.`);
    }
    seenDays.add(dayOfWeek);

    const dayName =
      typeof day.dayName === "string" && day.dayName.trim()
        ? day.dayName.trim()
        : ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dayOfWeek];

    const active = Boolean(day.active);
    const slotDurationMinutes = Math.round(Number(day.slotDurationMinutes) || 60);
    const bufferMinutes = Math.round(Number(day.bufferMinutes) || 0);

    if (slotDurationMinutes < 15 || slotDurationMinutes > 240) {
      throw new Error(`${dayName}: Appointment duration must be between 15 and 240 minutes.`);
    }
    if (bufferMinutes < 0 || bufferMinutes > 60) {
      throw new Error(`${dayName}: Break/interval buffer must be between 0 and 60 minutes.`);
    }

    const rawSlots = Array.isArray(day.slots) ? day.slots : [];
    const parsedSlots: { startTime: string; endTime: string; startM: number; endM: number }[] = [];

    for (const s of rawSlots) {
      if (!s || typeof s !== "object") continue;
      const slot = s as Record<string, unknown>;
      const startTime = typeof slot.startTime === "string" ? slot.startTime.trim() : "";
      const endTime = typeof slot.endTime === "string" ? slot.endTime.trim() : "";
      const startM = parseTimeToMinutes(startTime);
      const endM = parseTimeToMinutes(endTime);

      if (startM < 0 || endM < 0) {
        throw new Error(`${dayName}: Invalid time format (expected HH:MM).`);
      }
      if (startM >= endM) {
        throw new Error(`${dayName}: Start time (${startTime}) must be earlier than end time (${endTime}).`);
      }
      if (endM - startM < slotDurationMinutes) {
        throw new Error(
          `${dayName}: Working window ${startTime}–${endTime} is shorter than the ${slotDurationMinutes}-minute appointment duration.`
        );
      }
      parsedSlots.push({ startTime, endTime, startM, endM });
    }

    // Check overlapping periods on the same day
    parsedSlots.sort((a, b) => a.startM - b.startM);
    for (let i = 1; i < parsedSlots.length; i++) {
      if (parsedSlots[i].startM < parsedSlots[i - 1].endM) {
        throw new Error(
          `${dayName}: Overlapping working periods (${parsedSlots[i - 1].startTime}–${parsedSlots[i - 1].endTime} and ${parsedSlots[i].startTime}–${parsedSlots[i].endTime}).`
        );
      }
    }

    validated.push({
      dayOfWeek,
      dayName,
      active,
      slots: parsedSlots.map(({ startTime, endTime }) => ({ startTime, endTime })),
      slotDurationMinutes,
      bufferMinutes,
    });
  }

  return validated.sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

export function generateCandidateSlotsForDay(daySchedule: RecurringScheduleDay): string[] {
  if (!daySchedule || !daySchedule.active || !Array.isArray(daySchedule.slots)) {
    return [];
  }

  const duration = Math.max(15, Math.min(240, daySchedule.slotDurationMinutes || 60));
  const buffer = Math.max(0, Math.min(60, daySchedule.bufferMinutes || 0));
  const step = duration + buffer;
  const result: string[] = [];

  for (const period of daySchedule.slots) {
    const startM = parseTimeToMinutes(period.startTime);
    const endM = parseTimeToMinutes(period.endTime);
    if (startM < 0 || endM <= startM) continue;

    for (let cursor = startM; cursor + duration <= endM; cursor += step) {
      result.push(`${formatMinutes12h(cursor)} - ${formatMinutes12h(cursor + duration)}`);
    }
  }

  return result;
}
