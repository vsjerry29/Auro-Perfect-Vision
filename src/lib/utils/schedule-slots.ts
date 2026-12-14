import type { Booking, LeaveException, RecurringScheduleDay } from "@/lib/types";

export interface SchedulePeriod {
  id?: string;
  startTime: string;
  endTime: string;
}

export function createPeriodId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `per_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `per_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || "").trim());
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function formatMinutes24h(totalMins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatMinutes12h(totalMins: number): string {
  const normalized = ((totalMins % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 > 12 ? h24 - 12 : h24 === 0 ? 12 : h24;
  return `${h12}:${String(mins).padStart(2, "0")} ${ampm}`;
}

export function ensureSchedulePeriodIds(schedule: RecurringScheduleDay[]): RecurringScheduleDay[] {
  const seenIds = new Set<string>();
  return schedule.map((day) => ({
    ...day,
    slots: (day.slots || []).map((period) => {
      let id = period.id && period.id.trim() ? period.id.trim() : createPeriodId();
      while (seenIds.has(id)) {
        id = createPeriodId();
      }
      seenIds.add(id);
      return {
        id,
        startTime: period.startTime,
        endTime: period.endTime,
      };
    }),
  }));
}

/**
 * Finds the next non-overlapping available working window on a day without
 * cloning or resurrecting deleted periods. Returns null if no gap fits.
 */
export function suggestNextAvailablePeriod(
  existingSlots: SchedulePeriod[],
  slotDurationMinutes: number
): { id: string; startTime: string; endTime: string } | null {
  const minWidth = Math.max(30, slotDurationMinutes || 60);
  const clinicOpen = 9 * 60; // 09:00 IST
  const clinicClose = 21 * 60; // 21:00 IST
  const defaultOpen = 10 * 60 + 30; // 10:30 IST
  const defaultClose = 20 * 60 + 30; // 20:30 IST

  const validExisting = existingSlots
    .map((s) => ({
      startM: parseTimeToMinutes(s.startTime),
      endM: parseTimeToMinutes(s.endTime),
    }))
    .filter((s) => s.startM >= 0 && s.endM > s.startM)
    .sort((a, b) => a.startM - b.startM);

  if (validExisting.length === 0) {
    return {
      id: createPeriodId(),
      startTime: formatMinutes24h(defaultOpen),
      endTime: formatMinutes24h(defaultClose),
    };
  }

  // Try gaps between/after/before existing periods (with a 30-min break buffer where possible)
  const candidates: Array<{ startM: number; endM: number }> = [];
  const last = validExisting[validExisting.length - 1];
  if (last.endM + 30 + minWidth <= clinicClose) {
    candidates.push({
      startM: last.endM + 30,
      endM: Math.min(clinicClose, Math.max(last.endM + 30 + minWidth, defaultClose)),
    });
  }
  const first = validExisting[0];
  if (first.startM - 30 - minWidth >= clinicOpen) {
    const startM = Math.max(defaultOpen, clinicOpen);
    const endM = first.startM - 30;
    if (endM - startM >= minWidth) {
      candidates.push({ startM, endM });
    }
  }
  for (let i = 0; i < validExisting.length - 1; i++) {
    const gapStart = validExisting[i].endM + 15;
    const gapEnd = validExisting[i + 1].startM - 15;
    if (gapEnd - gapStart >= minWidth) {
      candidates.push({ startM: gapStart, endM: gapEnd });
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  const chosen = candidates[0];
  return {
    id: createPeriodId(),
    startTime: formatMinutes24h(chosen.startM),
    endTime: formatMinutes24h(chosen.endM),
  };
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
    const parsedSlots: { id: string; startTime: string; endTime: string; startM: number; endM: number }[] = [];
    const exactPairs = new Set<string>();

    for (const s of rawSlots) {
      if (!s || typeof s !== "object") continue;
      const slot = s as Record<string, unknown>;
      const startTime = typeof slot.startTime === "string" ? slot.startTime.trim() : "";
      const endTime = typeof slot.endTime === "string" ? slot.endTime.trim() : "";
      if (!startTime || !endTime) {
        throw new Error(`${dayName}: Every working period must specify both start and end times.`);
      }

      const startM = parseTimeToMinutes(startTime);
      const endM = parseTimeToMinutes(endTime);

      if (startM < 0 || endM < 0) {
        throw new Error(`${dayName}: Invalid time format (expected HH:MM).`);
      }
      if (startM >= endM) {
        throw new Error(
          `${dayName}: Start time (${startTime}) must be earlier than end time (${endTime}). Overnight ranges are not allowed.`
        );
      }
      const pairKey = `${startTime}-${endTime}`;
      if (exactPairs.has(pairKey)) {
        throw new Error(`${dayName}: Duplicate working period (${startTime}–${endTime}).`);
      }
      exactPairs.add(pairKey);

      if (endM - startM < slotDurationMinutes) {
        throw new Error(
          `${dayName}: Working window ${startTime}–${endTime} is shorter than the ${slotDurationMinutes}-minute appointment duration.`
        );
      }

      const id =
        typeof slot.id === "string" && slot.id.trim() ? slot.id.trim() : createPeriodId();
      parsedSlots.push({ id, startTime, endTime, startM, endM });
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
      slots: parsedSlots.map(({ id, startTime, endTime }) => ({ id, startTime, endTime })),
      slotDurationMinutes,
      bufferMinutes,
    });
  }

  return validated.sort((a, b) => a.dayOfWeek - b.dayOfWeek);
}

/**
 * Generates deduplicated slot strings for a single day schedule.
 * Defensively deduplicates by exact start/end minute bounds so duplicate
 * slots can never be emitted even if legacy data had overlapping periods.
 */
export function generateCandidateSlotsForDay(
  daySchedule: RecurringScheduleDay,
  therapistId = "global",
  dateStr = "template"
): string[] {
  if (!daySchedule || !daySchedule.active || !Array.isArray(daySchedule.slots)) {
    return [];
  }

  const duration = Math.max(15, Math.min(240, daySchedule.slotDurationMinutes || 60));
  const buffer = Math.max(0, Math.min(60, daySchedule.bufferMinutes || 0));
  const step = duration + buffer;

  const seenKeys = new Set<string>();
  const generated: Array<{ startM: number; label: string }> = [];

  for (const period of daySchedule.slots) {
    const startM = parseTimeToMinutes(period.startTime);
    const endM = parseTimeToMinutes(period.endTime);
    if (startM < 0 || endM <= startM) continue;

    for (let cursor = startM; cursor + duration <= endM; cursor += step) {
      const slotEnd = cursor + duration;
      const dedupKey = `${therapistId}|${dateStr}|${cursor}|${slotEnd}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      generated.push({
        startM: cursor,
        label: `${formatMinutes12h(cursor)} - ${formatMinutes12h(slotEnd)}`,
      });
    }
  }

  return generated.sort((a, b) => a.startM - b.startM).map((g) => g.label);
}

export function parseSingleTime12Or24(raw: string): number {
  const s = (raw || "").trim();
  const m12 = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(s);
  if (m12) {
    let h = Number(m12[1]);
    const mins = Number(m12[2]);
    const mer = m12[3].toUpperCase();
    if (h < 1 || h > 12 || mins < 0 || mins > 59) return -1;
    if (mer === "AM" && h === 12) h = 0;
    else if (mer === "PM" && h !== 12) h += 12;
    return h * 60 + mins;
  }
  return parseTimeToMinutes(s);
}

export function parseTimeSlotRange(
  timeSlot: string
): { startM: number; endM: number } | null {
  const parts = (timeSlot || "").split(/\s*[-–—]\s*/);
  if (parts.length !== 2) return null;
  const startM = parseSingleTime12Or24(parts[0]);
  const endM = parseSingleTime12Or24(parts[1]);
  if (startM < 0 || endM <= startM) return null;
  return { startM, endM };
}

export function findConflictingBookingsForSchedule(
  proposedSchedule: RecurringScheduleDay[],
  upcomingBookings: Booking[],
  therapistId: string,
  leaveExceptions: LeaveException[] = []
): Booking[] {
  const relevantBookings =
    therapistId === "global"
      ? upcomingBookings
      : upcomingBookings.filter((b) => b.therapistId === therapistId);

  const conflicts: Booking[] = [];
  for (const booking of relevantBookings) {
    if (booking.status === "cancelled" || booking.status === "completed") continue;

    // 1. Check genuine leave/holiday exceptions
    const onLeave = leaveExceptions.some(
      (l) =>
        l.date === booking.date &&
        (l.therapistId === booking.therapistId || l.therapistId === "all")
    );
    if (onLeave) {
      conflicts.push(booking);
      continue;
    }

    const d = new Date(`${booking.date}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) continue;
    const dow = d.getUTCDay();
    const daySched = proposedSchedule.find((item) => item.dayOfWeek === dow);
    if (!daySched || !daySched.active || daySched.slots.length === 0) {
      conflicts.push(booking);
      continue;
    }

    // 2. Existing appointments remain valid if their entire time range fits
    // within any active working period on that day, regardless of slot-grid alignment.
    const parsedRange = parseTimeSlotRange(booking.timeSlot);
    if (parsedRange) {
      const fitsInPeriod = daySched.slots.some((period) => {
        const pStart = parseTimeToMinutes(period.startTime);
        const pEnd = parseTimeToMinutes(period.endTime);
        return (
          pStart >= 0 &&
          pEnd > pStart &&
          pStart <= parsedRange.startM &&
          parsedRange.endM <= pEnd
        );
      });
      if (!fitsInPeriod) {
        conflicts.push(booking);
      }
      continue;
    }

    // 3. Fallback for non-standard/unparseable slot strings
    const validSlots = generateCandidateSlotsForDay(daySched, booking.therapistId, booking.date);
    if (!validSlots.includes(booking.timeSlot)) {
      conflicts.push(booking);
    }
  }
  return conflicts;
}
