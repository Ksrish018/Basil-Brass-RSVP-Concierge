import type { ReactNode } from "react";

export const metadata = {
  title: "Basil & Brass RSVP Concierge",
  description: "Every seat, accounted for.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
