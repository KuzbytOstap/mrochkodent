import type { Metadata } from "next";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AdminHeader } from "@/components/admin/admin-header";
import { NoticeBoard } from "@/components/admin/notices";
import { RemoveExceptionButton } from "@/components/admin/remove-exception-button";
import { ScheduleClosureForm } from "@/components/admin/schedule-closure-form";
import { WeeklyHoursForm } from "@/components/admin/weekly-hours-form";
import { getWorkingHours, listScheduleExceptions } from "@/lib/admin-api";
import { requireAdminSession } from "@/lib/admin-session";
import type {
  DoctorScheduleException,
  WorkingHours,
} from "@/lib/admin-types";
import { api } from "@/lib/api";
import type { Doctor } from "@/lib/booking-types";
import { formatDayTitle, kyivDateKey } from "@/lib/kyiv-time";

export const metadata: Metadata = {
  title: "Графік | MrochkoDent",
  robots: { index: false, follow: false },
};

/**
 * Графік лікарів: тижневий розклад і винятки на конкретні дати (закрити
 * весь день чи проміжок, видалити виняток).
 */
export default function SchedulePage() {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 sm:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <AdminHeader title="Графік" section="schedule" />
      <NoticeBoard>
        <div className="mt-5 sm:mt-6">
          <Suspense fallback={<ScheduleSkeleton />}>
            <Schedule />
          </Suspense>
        </div>
      </NoticeBoard>
    </main>
  );
}

async function Schedule() {
  // Сьогодні залежить від моменту запиту. Без сесії redirect() працює через
  // виняток, тому обидва виклики поза try.
  await connection();
  await requireAdminSession();
  const today = kyivDateKey(new Date());

  let doctors: Doctor[];
  let exceptions: DoctorScheduleException[];
  let hoursByDoctor: Record<string, WorkingHours[]>;
  try {
    doctors = await api<Doctor[]>("/doctors");
    const [list, hours] = await Promise.all([
      listScheduleExceptions(doctors, today),
      Promise.all(doctors.map((doctor) => getWorkingHours(doctor.id))),
    ]);
    exceptions = list;
    hoursByDoctor = Object.fromEntries(
      doctors.map((doctor, index) => [doctor.id, hours[index]]),
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("Schedule is unavailable", error);
    return (
      <StatePanel title="Графік тимчасово недоступний">
        Не вдалося завантажити лікарів і винятки. Оновіть сторінку за хвилину.
      </StatePanel>
    );
  }

  const options = doctors.map((doctor) => ({
    id: doctor.id,
    name: [doctor.lastName, doctor.firstName, doctor.middleName]
      .filter(Boolean)
      .join(" "),
  }));

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="max-w-3xl">
        <WeeklyHoursForm doctors={options} hoursByDoctor={hoursByDoctor} />
      </div>
      <div className="grid gap-8 lg:grid-cols-[24rem_minmax(0,1fr)] lg:items-start lg:gap-10">
        <ScheduleClosureForm today={today} doctors={options} />
        <ExceptionList exceptions={exceptions} />
      </div>
    </div>
  );
}

function describe(item: DoctorScheduleException): string {
  if (item.type === "WORKING_HOURS") {
    return `Інші робочі години: ${item.startTime} до ${item.endTime}`;
  }
  return item.startTime === null
    ? "Закрито весь день"
    : `Закрито ${item.startTime} до ${item.endTime}`;
}

/** Майбутні винятки за датами, від найближчої. */
function ExceptionList({
  exceptions,
}: {
  exceptions: DoctorScheduleException[];
}) {
  const byDate = new Map<string, DoctorScheduleException[]>();
  for (const item of exceptions) {
    byDate.set(item.date, [...(byDate.get(item.date) ?? []), item]);
  }

  return (
    <section aria-labelledby="schedule-exceptions" className="min-w-0">
      <h2 id="schedule-exceptions" className="text-lg font-semibold">
        Винятки від сьогодні
      </h2>
      {byDate.size === 0 ? (
        <p className="mt-2 text-ink-soft">
          Винятків немає: усі лікарі працюють за тижневим розкладом.
        </p>
      ) : (
        <div className="mt-3 space-y-5">
          {[...byDate].map(([date, items]) => (
            <section key={date} aria-labelledby={`exceptions-${date}`}>
              <h3
                id={`exceptions-${date}`}
                className="border-b border-line pb-1.5 font-semibold"
              >
                {formatDayTitle(date)}
              </h3>
              <ul className="mt-2 space-y-2">
                {items.map((item) => {
                  const descriptionId = `exception-${item.id}`;
                  const doctor = `${item.doctor.lastName} ${item.doctor.firstName}`;
                  const what = describe(item);
                  return (
                    <li
                      key={item.id}
                      data-exception={item.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-paper px-4 py-3 ${
                        item.type === "CLOSED"
                          ? "border-l-4 border-line border-l-danger"
                          : "border-line"
                      }`}
                    >
                      <p id={descriptionId} className="min-w-0 wrap-anywhere">
                        <span className="block font-semibold">{what}</span>
                        <span className="block">{doctor}</span>
                        {item.note && (
                          <span className="block text-sm text-ink-soft">
                            {item.note}
                          </span>
                        )}
                      </p>
                      <RemoveExceptionButton
                        doctorId={item.doctor.id}
                        exceptionId={item.id}
                        describedBy={descriptionId}
                        summary={`${doctor}, ${formatDayTitle(date).toLowerCase()}, ${what.toLowerCase()}`}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function StatePanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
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

function ScheduleSkeleton() {
  return (
    <div
      role="status"
      aria-label="Завантажуємо графік"
      className="grid gap-8 motion-safe:animate-pulse lg:grid-cols-[24rem_minmax(0,1fr)]"
    >
      <div className="h-96 rounded-2xl bg-line/40" />
      <div className="space-y-3">
        <div className="h-6 w-48 rounded bg-line/60" />
        <div className="h-16 rounded-xl bg-line/40" />
        <div className="h-16 rounded-xl bg-line/40" />
      </div>
    </div>
  );
}
