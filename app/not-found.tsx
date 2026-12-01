import Link from "next/link";

export default function NotFound() {
  return <div className="status-page"><h1>Not found</h1><p className="muted">This course or page is unavailable.</p><p><Link href="/">Browse courses</Link></p></div>;
}
