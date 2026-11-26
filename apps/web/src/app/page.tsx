import Link from "next/link";

// Тимчасова заглушка. Дизайн публічного сайту йде окремою задачею.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="font-display text-3xl font-medium">MrochkoDent</h1>
      <p className="text-ink-soft">Сайт у розробці.</p>
      <Link
        href="/booking"
        className="rounded-xl bg-spruce px-6 py-3 font-medium text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
      >
        Записатися на прийом
      </Link>
    </main>
  );
}
