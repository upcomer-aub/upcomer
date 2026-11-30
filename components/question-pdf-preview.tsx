"use client";

import { useState } from "react";
import type { QuestionPreview } from "@/lib/question-preview";
import styles from "./question-pdf-preview.module.css";

function SourceImage({ src, text, width, height }: { src: string; text: string; width: number; height: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="muted">The preview could not load. Use the PDF link below or open the extracted text.</p>;
  // This route serves a bounded PNG region directly, so Next image optimization would render it twice.
  return <a href={src} target="_blank" rel="noopener noreferrer" aria-label="Enlarge the original question image">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className={styles.image} width={width} height={height} loading="lazy" decoding="async" src={src} alt={text} onError={() => setFailed(true)} />
    <span className={styles.zoom}>Enlarge preview</span>
  </a>;
}

export function QuestionPdfPreview({ preview, text }: { preview: QuestionPreview; text: string }) {
  return <div className={styles.preview} data-question-preview>
    {preview.regions.map((region, index) => <SourceImage key={`${preview.questionId}:${region.page}`} src={`/question-previews/${encodeURIComponent(preview.questionId)}/${index + 1}`}
      width={Math.ceil(2 * (region.right - region.left + 16))} height={Math.ceil(2 * (region.bottom - region.top + 10))}
      text={index === 0 ? text : `Question continued on PDF page ${region.page}`} />)}
    <p className="muted"><a href={`/files/${encodeURIComponent(preview.fileId)}#page=${preview.regions[0].page}`} target="_blank" rel="noopener noreferrer">Open original PDF at page {preview.regions[0].page}</a></p>
    <details><summary>Extracted text</summary><p className={styles.extracted}>{text}</p></details>
  </div>;
}
