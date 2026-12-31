import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RKS HR MASTER",
  description: "Smart Management. Complete Control.",
};

// Theme is applied before paint to avoid a flash (stored in localStorage "rks-theme").
const themeScript = `try{var t=localStorage.getItem('rks-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
