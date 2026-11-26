import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { StaffBookingForm } from "@/components/admin/staff-booking-form";
import { requireAdminSession } from "@/lib/admin-session";
import { api } from "@/lib/api";
import type { Doctor, Service } from "@/lib/booking-types";
import { kyivDateKey } from "@/lib/kyiv-time";

export const metadata: Metadata = {
  title: "Новий запис | MrochkoDent",
  robots: { index: false, follow: false },
};

/** Ручний запис пацієнта персоналом. Оболонка статична, форма на кожен запит. */
export default function NewAppointmentPage() {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 sm:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Link
        href="/admin"
        className="-mx-2 inline-flex min-h-11 touch-manipulation items-center rounded-lg px-2 font-medium text-spruce underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-spruce"
      >
        До заявок
      </Link>
      <h1 className="mt-2 font-display text-[clamp(1.5rem,5vw,2rem)] leading-[1.1] font-medium">
        Новий запис
      </h1>
      <p className="mt-2 max-w-xl text-ink-soft">
        Для пацієнта, який записується телефоном чи на рецепції. Час обирається
        з вільних слотів лікаря.
      </p>

      <div className="mt-8">
        <Suspense fallback={<FormSkeleton />}>
          <StaffBooking />
        </Suspense>
      </div>
    </main>
  );
}

async function StaffBooking() {
  // Пререндер зупиняється тут, поза try: інакше блок catch нижче перехопив би
  // службову помилку пререндеру як недоступність API. Без сесії redirect()
  // теж працює через виняток, тому перевірка поза try.
  await connection();
  await requireAdminSession();

  let services: Service[];
  let doctors: Doctor[];
  try {
    [services, doctors] = await Promise.all([
      api<Service[]>("/services"),
      api<Doctor[]>("/doctors"),
    ]);
  } catch (error) {
    console.error("Staff booking data is unavailable", error);
    return (
      <StatePanel title="Створення запису тимчасово недоступне">
        Не вдалося завантажити послуги й лікарів. Оновіть сторінку за хвилину.
      </StatePanel>
    );
  }

  // Послуга без лікаря не має вільного часу, тому у формі її не показуємо.
  const bookable = services.filter((service) =>
    doctors.some((doctor) => doctor.serviceIds.includes(service.id)),
  );
  if (bookable.length === 0) {
    return (
      <StatePanel title="Немає послуг для запису">
        Спершу додайте послуги й лікарів, які їх надають.
      </StatePanel>
    );
  }

  return (
    <StaffBookingForm
      services={bookable}
      doctors={doctors}
      today={kyivDateKey(new Date())}
    />
  );
}

function StatePanel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className="max-w-xl rounded-2xl border border-line bg-paper p-6"
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2 text-ink-soft">{children}</p>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div
      role="status"
      aria-label="Завантажуємо послуги"
      className="max-w-2xl space-y-3 motion-safe:animate-pulse"
    >
      <div className="h-6 w-40 rounded bg-line/60" />
      <div className="h-16 rounded-xl bg-line/40" />
      <div className="h-16 rounded-xl bg-line/40" />
      <div className="h-16 rounded-xl bg-line/40" />
    </div>
  );
}
