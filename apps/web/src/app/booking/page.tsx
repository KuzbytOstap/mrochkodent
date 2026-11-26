import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookingForm } from "@/components/booking/booking-form";
import { api } from "@/lib/api";
import type { Doctor, Service } from "@/lib/booking-types";
import { kyivDateKey } from "@/lib/kyiv-time";

const TITLE = "Запис на прийом | MrochkoDent";
const DESCRIPTION =
  "Оберіть послугу, лікаря та зручний час. Адміністратор підтвердить заявку.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  // Посилання на запис часто відкривають із месенджерів: їм потрібен опис для прев'ю.
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: "website",
    locale: "uk_UA",
    siteName: "MrochkoDent",
  },
};

export default function BookingPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-8 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-16 sm:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <h1 className="font-display text-[clamp(1.75rem,6vw,2.75rem)] leading-[1.1] font-medium text-balance">
        Запис на прийом
      </h1>
      <p className="mt-3 max-w-xl text-ink-soft sm:mt-4 sm:text-lg">
        Оберіть послугу, лікаря та вільний час. Ми підтвердимо заявку зручним
        для вас способом.
      </p>

      <div className="mt-8 sm:mt-14">
        <Suspense fallback={<BookingSkeleton />}>
          <Booking />
        </Suspense>
      </div>
    </main>
  );
}

/** Послуги й лікарі завантажуються на кожен запит, а оболонка сторінки статична. */
async function Booking() {
  // Пререндер зупиняється тут, поза try: інакше блок catch нижче перехопив би
  // службову помилку пререндеру як недоступність API.
  await connection();

  let services: Service[];
  let doctors: Doctor[];
  try {
    [services, doctors] = await Promise.all([
      api<Service[]>("/services"),
      api<Doctor[]>("/doctors"),
    ]);
  } catch (error) {
    console.error("Booking data is unavailable", error);
    return (
      <Unavailable title="Онлайн-запис тимчасово недоступний">
        Спробуйте оновити сторінку за кілька хвилин.
      </Unavailable>
    );
  }

  // Послуга без лікаря не має вільного часу, тому у формі її не показуємо.
  const bookable = services.filter((service) =>
    doctors.some((doctor) => doctor.serviceIds.includes(service.id)),
  );
  if (bookable.length === 0) {
    return (
      <Unavailable title="Онлайн-запис поки не відкрито">
        Зараз немає послуг, доступних для запису через сайт.
      </Unavailable>
    );
  }

  return (
    <BookingForm
      services={bookable}
      doctors={doctors}
      today={kyivDateKey(new Date())}
    />
  );
}

function Unavailable({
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

function BookingSkeleton() {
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
