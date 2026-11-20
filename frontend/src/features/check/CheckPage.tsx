import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";

interface CheckResult {
  drawingNo: string;
  revCode: string;
  state: "current" | "superseded" | "withdrawn";
  issuedAt: string;
  latestRevCode?: string | null;
  latestIssuedAt?: string | null;
  drawingId?: string;
}

// The public page a printed QR code opens. No app chrome; big and high-contrast,
// readable on a phone outdoors
export function CheckPage() {
  const { token = "" } = useParams();
  const check = useQuery({
    queryKey: ["check", token],
    queryFn: () => api<CheckResult>(`/public/check/${encodeURIComponent(token)}`),
    retry: false,
  });

  const panel = (bg: string, children: React.ReactNode) => (
    <div
      className={`flex min-h-screen flex-col items-center justify-center gap-4 px-6 py-12 text-center ${bg}`}
    >
      {children}
    </div>
  );

  if (check.isPending) return panel("bg-background", <p className="text-xl">Checking...</p>);
  if (check.isError) {
    const unknown = check.error instanceof ApiError && check.error.status === 404;
    return panel(
      "bg-neutral-800 text-white",
      <>
        <p className="text-4xl font-black">
          {unknown ? "Not recognised" : "Can't check right now"}
        </p>
        <p className="max-w-sm text-lg">
          {unknown
            ? "This code does not belong to an issued drawing. Do not build from this print."
            : "Try again in a minute."}
        </p>
      </>
    );
  }

  const r = check.data;
  const head = (
    <p className="break-all font-mono text-2xl font-bold">
      {r.drawingNo} · {r.revCode}
    </p>
  );
  const link = r.drawingId && (
    <Link
      to={`/drawings/${r.drawingId}`}
      className="mt-4 rounded-md bg-white/90 px-5 py-3 text-lg font-semibold text-black"
    >
      Open the drawing
    </Link>
  );

  if (r.state === "current")
    return panel(
      "bg-green-700 text-white",
      <>
        <p className="text-6xl font-black tracking-tight">CURRENT</p>
        {head}
        <p className="text-lg">
          Issued for construction on {formatDate(r.issuedAt)}. This is the latest revision.
        </p>
        {link}
      </>
    );
  if (r.state === "superseded")
    return panel(
      "bg-red-700 text-white",
      <>
        <p className="text-6xl font-black tracking-tight">SUPERSEDED</p>
        {head}
        <p className="max-w-sm text-xl font-semibold">
          {r.latestRevCode
            ? `The latest is ${r.latestRevCode}, issued ${formatDate(r.latestIssuedAt)}. Do not build from this print.`
            : "No revision of this drawing is currently issued. Do not build from this print; ask the document controller."}
        </p>
        {link}
      </>
    );
  return panel(
    "bg-neutral-700 text-white",
    <>
      <p className="text-6xl font-black tracking-tight">WITHDRAWN</p>
      {head}
      <p className="max-w-sm text-xl font-semibold">
        This revision was withdrawn. Do not build from this print.
      </p>
      {link}
    </>
  );
}
