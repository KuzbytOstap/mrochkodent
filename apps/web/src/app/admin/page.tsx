import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminHeader } from "@/components/admin/admin-header";
import { AppointmentCard } from "@/components/admin/appointment-card";
import {
  adminFilterHref,
  FILTER_PARAM,
  parseAdminFilter,
} from "@/components/admin/filter";
import { FilterTabList, FilterTabs } from "@/components/admin/filter-tabs";
import { LinkPending } from "@/components/admin/link-pending";
import { NoticeBoard } from "@/components/admin/notices";
import { listAdminAppointments } from "@/lib/admin-api";
import { requireAdminSession } from "@/lib/admin-session";
import type { AdminAppointmentList, AdminFilter } from "@/lib/admin-types";

export const metadata: Metadata = {
  title: "Заявки | MrochkoDent",
  // Робоча сторінка персоналу з контактами пацієнтів: у пошуку їй не місце.
  robots: { index: false, follow: false },
};

const EMPTY: Record<AdminFilter, { title: string; hint: string }> = {
  pending: {
    title: "Немає заявок, що очікують рішення",
    hint: "Нові заявки із сайту з'являться тут. Щоб перевірити, оновіть сторінку.",
  },
  confirmed: {
    title: "Немає підтверджених заявок",
    hint: "Сюди потрапляють підтверджені заявки і записи, які створив персонал.",
  },
  all: {
    title: "Заявок ще немає",
    hint: "Перша з'явиться, коли пацієнт запишеться через сайт.",
  },
};

/**
 * Статична оболонка: заголовок, вихід і вкладки. У ній немає ні даних
 * пацієнтів, ні чогось залежного від сесії чи адреси. Усе це приходить на
 * кожен запит усередині меж Suspense.
 */
export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 sm:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <AdminHeader title="Заявки" section="requests" />

      <div className="mt-5 sm:mt-6">
        <Suspense fallback={<FilterTabList active={null} />}>
          <FilterTabs />
        </Suspense>
      </div>

      <NoticeBoard>
        {/* До широкого екрана картка йде одним стовпцем: обмежуємо ширину,
            щоб на планшеті рядки не розтягувалися на весь екран. */}
        <div className="mt-4 max-w-2xl lg:max-w-none">
          <Suspense fallback={<ListSkeleton />}>
            <Appointments searchParams={searchParams} />
          </Suspense>
        </div>
      </NoticeBoard>
    </main>
  );
}

/** Список завантажується на кожен запит: заявки змінюються щохвилини. */
async function Appointments({
  searchParams,
}: Pick<PageProps<"/admin">, "searchParams">) {
  // Пререндер зупиняється тут, поза try: інакше блок catch нижче перехопив би
  // службову помилку пререндеру як недоступність API.
  await connection();
  // Захист у глибину: завантажувач нижче теж перевіряє сесію. Без сесії тут
  // спрацьовує redirect(), а він працює через виняток, тому виклик поза try.
  await requireAdminSession();

  const filter = parseAdminFilter((await searchParams)[FILTER_PARAM]);

  let list: AdminAppointmentList;
  try {
    list = await listAdminAppointments(filter);
  } catch (error) {
    // Завантажувач може перенаправити на вхід: винятки Next.js ідуть далі,
    // а не стають повідомленням про недоступність.
    unstable_rethrow(error);
    console.error("Admin appointments are unavailable", error);
    return <Unavailable filter={filter} />;
  }

  const { items, total } = list;
  if (items.length === 0) {
    return (
      <StatePanel title={EMPTY[filter].title}>{EMPTY[filter].hint}</StatePanel>
    );
  }

  return (
    <>
      {total > items.length ? (
        // Решту заявок не видно зовсім, тому це не дрібна примітка.
        <p className="max-w-2xl rounded-xl bg-amber-soft px-4 py-3 font-medium text-amber">
          Показано {items.length} із {total}. Список починається з найраніших
          прийомів, решта не вмістилася.
        </p>
      ) : (
        <p className="text-sm text-ink-soft">Заявок: {total}</p>
      )}
      <ul className="mt-3 space-y-3">
        {items.map((appointment) => (
          // Ключ за id: відкрита форма відхилення лишається при своїй заявці,
          // коли список перемальовується після рішення щодо іншої.
          <li key={appointment.id}>
            <AppointmentCard appointment={appointment} />
          </li>
        ))}
      </ul>
    </>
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
      <div className="mt-2 text-ink-soft">{children}</div>
    </div>
  );
}

function Unavailable({ filter }: { filter: AdminFilter }) {
  return (
    <StatePanel title="Заявки тимчасово недоступні">
      <p>Не вдалося завантажити список. Спробуйте ще раз за хвилину.</p>
      {/* Перехід на ту саму адресу заново запитує список із сервера. */}
      <Link
        href={adminFilterHref(filter)}
        className="mt-4 inline-flex min-h-11 touch-manipulation items-center gap-2 rounded-xl border border-spruce px-4 font-medium text-spruce hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
      >
        Спробувати ще раз
        <LinkPending />
      </Link>
    </StatePanel>
  );
}

function ListSkeleton() {
  return (
    <div
      role="status"
      aria-label="Завантажуємо заявки"
      className="space-y-3 motion-safe:animate-pulse"
    >
      <div className="h-5 w-24 rounded bg-line/60" />
      <div className="h-64 rounded-2xl bg-line/40 lg:h-36" />
      <div className="h-64 rounded-2xl bg-line/40 lg:h-36" />
      <div className="h-64 rounded-2xl bg-line/40 lg:h-36" />
    </div>
  );
}
