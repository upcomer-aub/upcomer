import Link from "next/link";
import { Icon } from "@/components/icons";
import { LoginForm } from "@/components/login-form";
import { safeNext } from "@/lib/auth";

export const dynamic = "force-dynamic";

const messages: Record<string, string> = {
  invalid_credentials: "Invalid email or password.",
  unexpected: "Something went wrong. Please try again.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string; registered?: string; reset?: string }> }) {
  const { error, next: requestedNext, registered, reset } = await searchParams;
  const next = safeNext(requestedNext, "");
  return <div className="auth">
    <aside className="hero auth-hero">
      <span className="eyebrow">Welcome back</span>
      <p className="hero-lead">Pick up where you left off: your courses, practice and mock exams are waiting.</p>
      <ul className="auth-points">
        <li><span className="icon-wrap" aria-hidden="true"><Icon name="file" /></span>Previous exams for every course</li>
        <li><span className="icon-wrap" aria-hidden="true"><Icon name="pencil" /></span>Practice that adapts to your weak topics</li>
        <li><span className="icon-wrap" aria-hidden="true"><Icon name="timer" /></span>Timed mock exams with results</li>
      </ul>
    </aside>
    <div className="auth-panel"><h1>Log In</h1><p className="muted">{next ? "Log in to go back to the page you were on." : "Log in to open My Courses."}</p>
    {registered && <p className="notice" role="status">Account created. Log in to continue.</p>}
    {reset && <p className="notice" role="status">Your password was changed. Log in with your new password.</p>}
    {error && <p className="notice error" role="alert">{messages[error] ?? messages.unexpected}</p>}
    <LoginForm next={next} failed={Boolean(error)} />
    <p className="muted auth-switch"><Link href="/forgot-password">Forgot password?</Link></p>
    <p className="muted auth-switch">No account yet? <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}>Create one</Link>.</p>
  </div></div>;
}
