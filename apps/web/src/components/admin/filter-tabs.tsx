"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ADMIN_FILTER_LABELS,
  ADMIN_FILTERS,
  type AdminFilter,
} from "@/lib/admin-types";
import { adminFilterHref, FILTER_PARAM, parseAdminFilter } from "./filter";
import { LinkPending } from "./link-pending";

/**
 * Вкладки фільтра. Активну беремо з адреси в браузері, а не з відповіді
 * сервера: вкладки лишаються на місці, поки список завантажується, і не
 * зникають, якщо API недоступний.
 */
export function FilterTabs() {
  const searchParams = useSearchParams();
  return (
    <FilterTabList active={parseAdminFilter(searchParams.get(FILTER_PARAM))} />
  );
}

/**
 * Розмітка вкладок. Без active це заглушка для статичної оболонки, де адреса
 * ще невідома: ті самі посилання тих самих розмірів, жодне не позначене.
 */
export function FilterTabList({ active }: { active: AdminFilter | null }) {
  return (
    <nav aria-label="Фільтр заявок">
      {/* Підписи різної довжини, тому ширина вкладки йде за текстом. Вужчі
          поля на малому екрані вміщують усі три в один рядок на 360px; якщо
          місця все ж бракує, довгий підпис переноситься, а не виштовхує
          сусідів за край. */}
      <ul className="flex gap-1 rounded-xl border border-line bg-paper p-1 sm:inline-flex">
        {ADMIN_FILTERS.map((filter) => (
          <li key={filter} className="flex flex-auto">
            <Link
              href={adminFilterHref(filter)}
              aria-current={filter === active ? "page" : undefined}
              className="relative flex min-h-11 min-w-11 flex-1 touch-manipulation items-center justify-center rounded-lg px-2 py-1.5 text-center text-[0.9375rem] leading-tight font-medium text-ink-soft select-none [-webkit-tap-highlight-color:transparent] hover:bg-porcelain hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce aria-[current=page]:bg-mint aria-[current=page]:text-spruce-deep aria-[current=page]:ring-1 aria-[current=page]:ring-spruce min-[400px]:px-3 sm:px-4"
            >
              {ADMIN_FILTER_LABELS[filter]}
              <LinkPending className="absolute top-1.5 right-1.5" />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
