import type { Metadata } from "next";
import localFont from "next/font/local";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { ThemeToggle } from "@/components/theme-toggle";
import { WebVitals } from "@/components/web-vitals";
import { getCurrentUser } from "@/lib/auth";
import { logOutAction } from "@/lib/auth-actions";
import "./globals.css";

export const metadata: Metadata = { title: "Upcomer", description: "Previous exams, practice questions and mock exams for your courses, in one place" };

// Plus Jakarta Sans, latin, from app/fonts (SIL Open Font License, app/fonts/OFL.txt), so the build never fetches Google
// Fonts. The metrics-matched fallback avoids layout shift while it loads.
const plusJakartaSans = localFont({
  src: [
    { path: "./fonts/PlusJakartaSans-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/PlusJakartaSans-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/PlusJakartaSans-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/PlusJakartaSans-700.woff2", weight: "700", style: "normal" },
    { path: "./fonts/PlusJakartaSans-800.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  variable: "--font-jakarta",
});

// Runs before first paint: applies a stored light/dark choice. Without one, CSS follows the device setting.
const themeScript = `try{var t=localStorage.getItem("upcomer-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();
  return <html lang="en" className={plusJakartaSans.variable} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body><header className="site-header"><div className="site-header-inner">
    <Link className="brand" href="/"><span className="brand-mark" aria-hidden="true"><Icon name="grad" size={20} /></span>Upcomer</Link>
    <div className="header-actions">
      <nav className="site-nav" aria-label="Account">
        {user
          ? <>{user.role === "ADMIN" && <><Link href="/admin">Admin</Link><Link href="/admin/submissions">Review</Link><Link href="/admin/monitoring">Monitoring</Link></>}<Link href="/my-courses"><Icon name="book" size={16} className="nav-label-optional" />My Courses</Link><Link href="/profile"><Icon name="user" size={16} className="nav-label-optional" />Profile</Link><form action={logOutAction}><button type="submit"><Icon name="logout" size={16} className="nav-label-optional" />Log out</button></form></>
          : <><Link href="/login">Log in</Link><Link className="nav-cta" href="/signup">Sign up</Link></>}
      </nav>
      <ThemeToggle />
    </div>
  </div></header><main className="container">{children}</main><WebVitals /></body></html>;
}
