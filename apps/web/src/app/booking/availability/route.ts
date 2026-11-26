import { api, ApiError } from "@/lib/api";
import type { Slot } from "@/lib/booking-types";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Вільні слоти для форми запису. Читання винесене в route handler, а не в
 * server function: відвідувач швидко перемикає послугу й лікаря, і такі
 * запити мають іти паралельно та скасовуватися.
 */
export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const serviceId = params.get("serviceId") ?? "";
  const doctorId = params.get("doctorId");
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";

  if (
    !UUID.test(serviceId) ||
    (doctorId !== null && !UUID.test(doctorId)) ||
    !DATE.test(from) ||
    !DATE.test(to)
  ) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }

  const query = new URLSearchParams({ serviceId, from, to });
  if (doctorId) query.set("doctorId", doctorId);

  try {
    const { slots } = await api<{ slots: Slot[] }>(`/availability?${query}`);
    return Response.json({ slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) {
      // 404: послугу чи лікаря вимкнули; 429: ліміт запитів.
      return Response.json({ error: "rejected" }, { status: error.status });
    }
    console.error("Availability API failed", error);
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
}
