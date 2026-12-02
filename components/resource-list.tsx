import { Icon } from "@/components/icons";
import type { getCourseExams } from "@/lib/courses";
import { examTypeLabel } from "@/lib/file-metadata-rules";

type Resources = Awaited<ReturnType<typeof getCourseExams>>;
export function ResourceList({ resources, emptyMessage }: { resources: Resources; emptyMessage: string }) {
  if (!resources.length) return <p className="card muted">{emptyMessage}</p>;
  return <div className="list">{resources.map(file => <article className="card file-card" key={file.id}>
    <span className="file-icon" aria-hidden="true"><Icon name={file.examType ? "file" : "book"} size={20} /></span>
    <h3>{file.title}</h3>
    {file.professor && <p className="muted">{file.professor.name}</p>}
    <ul className="chips">
      {file.year && <li className="chip">Year: {file.year}</li>}
      {file.term && <li className="chip">Term: {file.term.name}</li>}
      {file.examType && <li className="chip">Type: {examTypeLabel(file.examType)}</li>}
      {file.topic && <li className="chip">Topic: {file.topic}</li>}
    </ul>
    <a className="button" href={`/files/${encodeURIComponent(file.id)}`} target="_blank" rel="noopener noreferrer">Open Original File<Icon name="external" size={16} /></a>
  </article>)}</div>;
}
