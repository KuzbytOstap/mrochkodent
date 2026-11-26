"use client";

import {
  createContext,
  use,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

export type NoticeTone = "success" | "warning" | "error";

interface Notice {
  id: number;
  tone: NoticeTone;
  text: string;
}

type ShowNotice = (tone: NoticeTone, text: string) => void;

const NoticeContext = createContext<ShowNotice | null>(null);

/** Показати повідомлення про результат дії над заявкою. */
export function useNotice(): ShowNotice {
  const show = use(NoticeContext);
  if (!show) throw new Error("useNotice must be used inside <NoticeBoard>");
  return show;
}

/**
 * Тримає повідомлення про рішення і показує їх над списком. Стан живе тут,
 * вище за межу Suspense зі списком: після рішення сервер перемальовує список,
 * заявка зникає з «Очікують рішення», а повідомлення про неї лишається.
 */
export function NoticeBoard({ children }: { children: ReactNode }) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const lastId = useRef(0);

  const show = useCallback<ShowNotice>((tone, text) => {
    const next: Notice = { id: ++lastId.current, tone, text };
    setNotices((current) => {
      // Повідомлення стосується останньої дії, тому нове заміняє попереднє:
      // область прилипає до верху екрана, і стопка заступила б список на
      // телефоні. Єдиний виняток: успіх не ховає відмову, яку ще не закрили.
      // Два рішення можуть летіти одночасно, і відмова за першим не має
      // зникнути непоміченою через успіх другого.
      const failure =
        tone === "success"
          ? current.find((notice) => notice.tone !== "success")
          : undefined;
      return failure ? [next, failure] : [next];
    });
  }, []);

  // Next.js не знімає сторінку під час переходу, а ховає її і зберігає стан.
  // Без цього після повернення на екрані висіло б повідомлення про давню дію.
  useLayoutEffect(
    () => () => setNotices((current) => (current.length > 0 ? [] : current)),
    [],
  );

  return (
    <NoticeContext value={show}>
      {/* Область є в розмітці від початку, навіть порожня: інакше екранний
          читач не оголосив би перше повідомлення. Вона прилипає до верху
          екрана, бо рішення часто ухвалюють унизу довгого списку. */}
      <div
        aria-live="polite"
        className={`sticky top-[calc(0.5rem+env(safe-area-inset-top))] z-10 grid max-w-2xl gap-2 ${
          notices.length > 0 ? "mt-4" : ""
        }`}
      >
        {notices.map((notice) => (
          <NoticeItem
            key={notice.id}
            notice={notice}
            onDismiss={() =>
              setNotices((current) =>
                current.filter((item) => item.id !== notice.id),
              )
            }
          />
        ))}
      </div>
      {children}
    </NoticeContext>
  );
}

// Тон видно не лише з кольору: у кожного своя піктограма, а сам текст каже,
// вдалося зберегти рішення чи ні.
const TONES: Record<NoticeTone, { box: string; icon: ReactNode }> = {
  success: {
    box: "border-spruce/30 bg-mint text-spruce-deep",
    icon: (
      <>
        <circle cx="10" cy="10" r="7.5" />
        <path d="M6.6 10.3l2.3 2.3 4.5-4.9" />
      </>
    ),
  },
  warning: {
    box: "border-amber/30 bg-amber-soft text-amber",
    icon: (
      <>
        <circle cx="10" cy="10" r="7.5" />
        <path d="M10 9.4v4.1M10 6.4v.2" />
      </>
    ),
  },
  error: {
    box: "border-danger/30 bg-danger-soft text-danger",
    icon: (
      <>
        <path d="M10 3.4l7.3 12.8H2.7z" />
        <path d="M10 8.4v3.4M10 13.9v.2" />
      </>
    ),
  },
};

function NoticeItem({
  notice,
  onDismiss,
}: {
  notice: Notice;
  onDismiss: () => void;
}) {
  const tone = TONES[notice.tone];
  return (
    <div
      className={`flex items-start gap-3 rounded-xl border py-1 pr-1 pl-4 shadow-[0_12px_32px_-16px_rgb(11_93_87/0.35)] ${tone.box}`}
    >
      <svg
        aria-hidden
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-3 size-5 shrink-0"
      >
        {tone.icon}
      </svg>
      {/* Ім'я пацієнта в тексті вводить відвідувач: довге слово має
          переноситися, а не розпирати екран. */}
      <p className="min-w-0 flex-1 py-2.5 font-medium wrap-anywhere">
        {notice.text}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Закрити повідомлення"
        className="grid size-11 shrink-0 touch-manipulation place-items-center rounded-lg hover:bg-paper/60 focus-visible:outline-2 focus-visible:outline-current"
      >
        <svg
          aria-hidden
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="size-5"
        >
          <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />
        </svg>
      </button>
    </div>
  );
}
