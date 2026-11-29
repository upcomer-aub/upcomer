import { db } from "@/lib/db";
import { COUNTED_EXAM_PAPERS } from "@/lib/file-visibility";
import { getLearningProfile, topicKey, type LearningProfile } from "@/lib/learning-profile";
import { logError } from "@/lib/logger";
import { getCoveredTopics } from "@/lib/topic-covered";
import { selectStrengths, type CourseTopicCount, type TopicStrengths } from "@/lib/topic-strengths-rules";

// US-26: a student's strongest and weakest topics in one course. Reads that course's learning profile through
// getLearningProfile (never another course's, never another student's) and the course's published exam-paper topics.
// Nothing here checks the caller: the page calls requireUser() first and passes the session user's ID. Topics are never
// logged.

// What the "Your topics" page reads for one student in one course. Its sections (US-26, US-30, US-32) share one read.
export type TopicInputs = {
  profile: LearningProfile;
  // The course's topics by topic key, each with its number of published exam papers.
  courseTopics: Map<string, CourseTopicCount>;
  // All the course's published exam papers, tagged with a topic or not.
  totalPapers: number;
  // The topic keys the student marked as already covered in this course (US-32).
  covered: Set<string>;
};
// A failed read, and which one. `cause` is the original error.
export class TopicReadFailed extends Error {
  constructor(public source: "profile" | "course_topics" | "covered", public cause: unknown) { super(source); }
}
const errorType = (error: unknown) => (error instanceof Error ? error.name : "Unknown");

// The course's topics by topic key: each named as its newest published exam paper writes it (like the confidence page),
// with the number of published exam papers that carry it, which is the topic's exam frequency. A paper counts only if it
// has questions in the bank (COUNTED_EXAM_PAPERS, fix list U1), as in the Upcomer Exam, so "Y papers" is the same number.
async function getCourseTopicCounts(courseId: string): Promise<Pick<TopicInputs, "courseTopics" | "totalPapers">> {
  const papers = await db.courseFile.findMany({
    where: { courseId, ...COUNTED_EXAM_PAPERS },
    select: { topic: true },
    orderBy: [{ year: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
  });
  const courseTopics = new Map<string, CourseTopicCount>();
  for (const { topic } of papers) {
    const key = topicKey(topic);
    if (!key) continue;
    const entry = courseTopics.get(key);
    if (entry) entry.paperCount++;
    else courseTopics.set(key, { topic: topic!.replace(/\s+/g, " ").trim(), paperCount: 1 });
  }
  return { courseTopics, totalPapers: papers.length };
}

// The three reads, read fresh on every call (nothing is cached). Throws TopicReadFailed naming the read that failed; the
// caller logs it.
export async function readTopicInputs(userId: string, courseId: string): Promise<TopicInputs> {
  const [profile, course, covered] = await Promise.all([
    getLearningProfile(userId, courseId).catch(error => { throw new TopicReadFailed("profile", error); }),
    getCourseTopicCounts(courseId).catch(error => { throw new TopicReadFailed("course_topics", error); }),
    getCoveredTopics(userId, courseId).catch(error => { throw new TopicReadFailed("covered", error); }),
  ]);
  return { profile, ...course, covered };
}

// `inputs` lets the page share one read between its sections; without it the function reads for itself.
export async function getTopicStrengths(userId: string, courseId: string, inputs: Promise<TopicInputs> = readTopicInputs(userId, courseId)): Promise<TopicStrengths> {
  let result: TopicStrengths;
  try {
    const { profile, courseTopics, covered } = await inputs;
    result = selectStrengths(profile, courseTopics, covered);
  } catch (error) {
    // One line per failed page load: which read failed and the error's type, never its message.
    const failure = error instanceof TopicReadFailed ? error : null;
    logError("topic_strengths_retrieval_failed", { userId, courseId, source: failure?.source ?? "selection", errorType: errorType(failure ? failure.cause : error) });
    throw failure ? failure.cause : error;
  }
  if (result.invalidRows) logError("topic_strengths_invalid_data", { userId, courseId, invalidTopics: String(result.invalidRows) });
  return result;
}
