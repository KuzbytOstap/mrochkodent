import { useCallback, useEffect, useMemo, useState } from "react";
import type { Slot } from "@/lib/booking-types";
import { addDays, kyivDateKey } from "@/lib/kyiv-time";
import { WINDOW_DAYS, type Availability } from "./slot-picker";

const ANY_DOCTOR = "any";

/**
 * Вільні слоти на двотижневе вікно з /booking/availability. Спільне для
 * публічної форми запису й ручного запису в адмінці: обидві показують той
 * самий вільний час, який рахує API.
 */
export function useAvailability(
  serviceId: string | null,
  /** null: усі лікарі, що надають послугу. */
  doctorId: string | null,
  windowStart: string,
): { availability: Availability; reload: () => void } {
  // Змінюється, коли той самий запит доступності треба повторити.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    slots: Slot[] | null;
  } | null>(null);

  const requestKey = serviceId
    ? [serviceId, doctorId ?? ANY_DOCTOR, windowStart, attempt].join("|")
    : null;

  useEffect(() => {
    if (!requestKey) return;
    const [id, doctor, from] = requestKey.split("|");
    const query = new URLSearchParams({
      serviceId: id,
      from,
      to: addDays(from, WINDOW_DAYS - 1),
    });
    if (doctor !== ANY_DOCTOR) query.set("doctorId", doctor);

    const controller = new AbortController();
    fetch(`/booking/availability?${query}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Availability ${response.status}`);
        const { slots } = (await response.json()) as { slots: Slot[] };
        setLoaded({ key: requestKey, slots });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoaded({ key: requestKey, slots: null });
        }
      });
    return () => controller.abort();
  }, [requestKey]);

  const availability: Availability = useMemo(() => {
    if (!loaded || loaded.key !== requestKey) return { status: "loading" };
    if (!loaded.slots) return { status: "error" };
    const slotsByDate = new Map<string, Slot[]>();
    for (const slot of loaded.slots) {
      const key = kyivDateKey(slot.startsAt);
      slotsByDate.set(key, [...(slotsByDate.get(key) ?? []), slot]);
    }
    return { status: "ready", slotsByDate };
  }, [loaded, requestKey]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { availability, reload };
}

/**
 * Вибір дня і часу дійсний лише доти, доки він є серед завантажених слотів.
 * Без обраного дня береться перший вільний.
 */
export function resolveSelection(
  availability: Availability,
  pickedDate: string | null,
  pickedSlot: string | null,
): { date: string | null; slot: string | null } {
  const slotsByDate =
    availability.status === "ready" ? availability.slotsByDate : null;
  const date =
    pickedDate && slotsByDate?.has(pickedDate)
      ? pickedDate
      : (slotsByDate?.keys().next().value ?? null);
  const slot =
    (date &&
      slotsByDate?.get(date)?.find((s) => s.startsAt === pickedSlot)
        ?.startsAt) ||
    null;
  return { date, slot };
}
