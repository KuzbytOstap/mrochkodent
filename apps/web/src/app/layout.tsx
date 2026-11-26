import type { Metadata, Viewport } from "next";
import { Onest, Unbounded } from "next/font/google";
import "./globals.css";

const onest = Onest({
  subsets: ["cyrillic", "latin"],
  variable: "--font-onest",
});

// Лише для заголовків.
const unbounded = Unbounded({
  subsets: ["cyrillic", "latin"],
  variable: "--font-unbounded",
});

export const metadata: Metadata = {
  title: "MrochkoDent",
  description: "Стоматологія MrochkoDent",
  // iOS не має перетворювати номери й дати у посилання: у талоні запису це
  // текст, а не дія.
  formatDetection: { telephone: false, date: false, address: false, email: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Сторінка займає весь екран, а відступи від вирізів і системної смуги
  // задають env(safe-area-inset-*) нижче та на сторінках.
  viewportFit: "cover",
  themeColor: "#f3f6f4",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="uk"
      className={`${onest.variable} ${unbounded.variable} antialiased`}
    >
      <body className="flex min-h-dvh flex-col bg-porcelain pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] font-sans text-ink">
        {children}
      </body>
    </html>
  );
}
