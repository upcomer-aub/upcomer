import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { retryExamAction } from "@/lib/exam-processing-actions";
import { canRetryRun, getExamProcessingRuns, processingReason } from "@/lib/exam-processing";
import { isFileProblem } from "@/lib/exam-processing-reasons";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ searchParams }: { searchParams: Promise<{ retried?: string; error?: string }> }) {
  await requireAdmin("/admin/processing");
  const { retried, error } = await searchParams;
  // Prisma may load the relation after the files: a concurrently deleted file/run can disappear between reads.
  const files = (await getExamProcessingRuns()).filter(file => file.processingRuns.length > 0);
  return <><Link className="back" href="/admin">← Admin</Link><span className="eyebrow">Admin</span><h1>Exam processing</h1>
    <p className="muted">Each uploaded or approved PDF is checked for questions. Failed attempts can be retried after the file is fixed.</p>
    {retried && <p className="notice" role="status">Processing was retried. See its latest result below.</p>}
    {error && <p className="notice error" role="alert">This exam cannot be retried right now.</p>}
    {files.length ? <ul className="list catalog-list">{files.map(file => {
      const run = file.processingRuns[0];
      const interrupted = run.status === "RUNNING" && canRetryRun(run);
      return <li className="card" key={file.id}><span className="eyebrow">{file.course.code}</span><h2>{file.title}</h2>
        <p>Status: {run.status === "SUCCEEDED" ? "Completed" : run.status === "RUNNING" && !interrupted ? "Processing" : "Failed"}</p>
        {canRetryRun(run) && <><p>Stage: {run.stage === "EXTRACTION" ? "Text extraction" : "Question grouping"}</p>
          <p role="alert">Reason: {interrupted ? "Processing stopped before a result was recorded." : processingReason(run.reason)}</p>
          <form action={retryExamAction}><input type="hidden" name="fileId" value={file.id} /><input type="hidden" name="runId" value={run.id} /><button className="button" type="submit">Retry</button></form>
          {/* Task 2 (C4): a retry reads the same file again, so a problem in the file itself also offers the fix that works. */}
          {!interrupted && isFileProblem(run.reason) && <>
            <p className="muted">Retrying reads the same file again. Replace it with a typed, searchable PDF to fix this.</p>
            <p className="catalog-links"><Link href={`/admin/files/${encodeURIComponent(file.id)}/manage`} aria-label={`Replace the file of ${file.title}`}>Replace file</Link></p>
          </>}</>}
      </li>;
    })}</ul> : <p className="card muted">No exams have been processed yet.</p>}
  </>;
}
