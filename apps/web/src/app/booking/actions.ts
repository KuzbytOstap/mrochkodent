"use server";

import { api, ApiError } from "@/lib/api";
import type {
  Appointment,
  BookingRequest,
  BookingResult,
} from "@/lib/booking-types";
import { fieldErrorsFromApi } from "@/lib/booking-validation";

/**
 * Надсилає заявку в API. Очікувані відмови повертає значенням, щоб форма
 * могла відреагувати на кожну окремо і не втратила введені дані.
 */
export async function submitBooking(
  request: BookingRequest,
): Promise<BookingResult> {
  // Server function можна викликати прямим POST, тому передаємо далі лише
  // відомі поля. Перевіряє їх API.
  const body: BookingRequest = {
    serviceId: request.serviceId,
    doctorId: request.doctorId,
    startsAt: request.startsAt,
    firstName: request.firstName,
    lastName: request.lastName,
    middleName: request.middleName,
    phone: request.phone,
    email: request.email,
    contactChannel: request.contactChannel,
    comment: request.comment,
    consent: request.consent,
  };

  try {
    const appointment = await api<Appointment>("/appointments", {
      method: "POST",
      body,
    });
    return { ok: true, appointment };
  } catch (error) {
    if (!(error instanceof ApiError)) {
      console.error("Booking API is unreachable", error);
      return { ok: false, kind: "unavailable" };
    }
    switch (error.status) {
      case 409:
        return { ok: false, kind: "conflict" };
      case 404:
        return { ok: false, kind: "stale" };
      case 400:
        return {
          ok: false,
          kind: "invalid",
          fieldErrors: fieldErrorsFromApi(error.detail),
        };
      case 429:
        // Ліміт на номер телефону API позначає власним повідомленням,
        // решта 429 це загальний ліміт запитів.
        return {
          ok: false,
          kind: String(error.detail).includes("phone")
            ? "phoneLimit"
            : "rateLimit",
        };
      default:
        console.error("Booking API failed", error.status, error.detail);
        return { ok: false, kind: "unavailable" };
    }
  }
}
