import {
  ADMIN_FILTERS,
  DEFAULT_ADMIN_FILTER,
  type AdminFilter,
} from "@/lib/admin-types";

/** Параметр адреси, що тримає фільтр: /admin?status=... */
export const FILTER_PARAM = "status";

/**
 * Фільтр із параметра адреси. Адресу можна набрати руками, тому невідоме чи
 * порожнє значення зводиться до фільтра за замовчуванням. Із кількох значень
 * береться перше, як це робить URLSearchParams.get у браузері: сервер і
 * вкладки мають обрати той самий фільтр.
 */
export function parseAdminFilter(
  value: string | string[] | null | undefined,
): AdminFilter {
  const candidate = Array.isArray(value) ? value[0] : value;
  return (
    ADMIN_FILTERS.find((filter) => filter === candidate) ?? DEFAULT_ADMIN_FILTER
  );
}

export function adminFilterHref(filter: AdminFilter): string {
  return `/admin?${FILTER_PARAM}=${filter}`;
}
