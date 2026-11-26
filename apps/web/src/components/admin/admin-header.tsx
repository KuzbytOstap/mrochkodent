import Link from "next/link";
import { ADMIN_LOGOUT_PATH } from "@/lib/admin-session";
import { CALENDAR_PATH } from "./calendar-params";
import { LinkPending } from "./link-pending";

export type AdminSection = "requests" | "calendar" | "schedule";

const SECTIONS: { id: AdminSection; label: string; href: string }[] = [
  { id: "requests", label: "Заявки", href: "/admin" },
  { id: "calendar", label: "Календар", href: CALENDAR_PATH },
  { id: "schedule", label: "Графік", href: "/admin/schedule" },
];

/**
 * Шапка розділів адмінки: заголовок, створення запису, вихід і перемикач між
 * заявками, календарем і графіком. Статична: не залежить ні від сесії, ні від
 * адреси, тож входить у пререндерену оболонку сторінки.
 */
export function AdminHeader({
  title,
  section,
}: {
  title: string;
  section: AdminSection;
}) {
  return (
    <>
      {/* На вузькому телефоні кнопки переходять під заголовок, а не
          виштовхують «Вийти» за край екрана. */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="font-display text-[clamp(1.5rem,5vw,2rem)] leading-[1.1] font-medium">
          {title}
        </h1>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/new"
            className="inline-flex min-h-11 touch-manipulation items-center rounded-xl bg-spruce px-4 font-semibold whitespace-nowrap text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce active:bg-spruce-deep"
          >
            Створити запис
          </Link>
          {/* Звичайна форма, а не server function: вихід має завантажити
              сторінку входу як новий документ, щоб дані пацієнтів не
              лишилися в пам'яті вкладки. */}
          <form action={ADMIN_LOGOUT_PATH} method="post">
            <button
              type="submit"
              className="min-h-11 touch-manipulation rounded-xl border border-line bg-paper px-4 font-medium hover:border-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
            >
              Вийти
            </button>
          </form>
        </div>
      </header>

      <nav aria-label="Розділи адмінки" className="mt-4">
        <ul className="flex gap-6 border-b border-line">
          {SECTIONS.map((item) => (
            <li key={item.id}>
              <Link
                href={item.href}
                aria-current={item.id === section ? "page" : undefined}
                className="-mb-px flex min-h-11 touch-manipulation items-center gap-1.5 border-b-2 border-transparent font-medium text-ink-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce aria-[current=page]:border-spruce aria-[current=page]:text-ink"
              >
                {item.label}
                <LinkPending />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
