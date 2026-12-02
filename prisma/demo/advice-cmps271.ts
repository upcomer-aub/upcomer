// Demo advice for CMPS271 (Software Engineering) for `npm run db:seed-demo -- --advice-cmps271`. Pure: the content, and
// planAdviceSeed(), which compares it with what exists and returns what to ADD and what to SKIP. Nothing is ever updated or
// deleted, and every row has a fixed "demo-" ID, so running it again adds nothing.
//
// The students are invented; none refers to a real person. The tips are general study advice about the topics the
// course's finals cover; they name no one, claim no grades, and say nothing about the professor.
import { ADVICE_BODY_MAX_LENGTH, ADVICE_LINK_TITLE_MAX_LENGTH, ADVICE_TITLE_MAX_LENGTH, cleanAdviceBody, collapseSpaces, parseResourceLink, topicKeyOf } from "../../lib/advice-rules";
import { ADVICE_COMMENT_MAX_LENGTH } from "../../lib/advice-comment-rules";
import { hasReadableText } from "../../lib/readable-text";

export const ADVICE_COURSE_CODE = "CMPS271";
export const STUDENT_DOMAIN = "demo.upcomer.test";

export type SeedStudent = { id: string; name: string; email: string };
// Students 1 to 5 write the posts; student 6 only marks posts helpful and replies, so the top post can reach 5 marks
// without anyone marking their own advice.
export const SEED_STUDENTS: SeedStudent[] = [
  ["Rayan Saliba", 1], ["Nour Azzam", 2], ["Tarek Fawaz", 3], ["Sana Melki", 4], ["Joud Halabi", 5], ["Omar Rizkallah", 6],
].map(([name, n]) => ({ id: `demo-se-student-${n}`, name: String(name), email: `${String(name).toLowerCase().replace(/\s+/g, ".")}@${STUDENT_DOMAIN}` }));

// Where a post is attached. EXAM: the newest ("newest") or the oldest ("oldest") published Final; SESSION: the term of the
// newest Final; TOPIC: a topic that a published CMPS271 file carries.
export type ScopeIntent = { kind: "COURSE" } | { kind: "EXAM"; final: "newest" | "oldest" } | { kind: "SESSION" } | { kind: "TOPIC"; topic: string };

export type SeedPost = {
  id: string; author: number; isAnonymous: boolean; scope: ScopeIntent; title: string; body: string;
  resourceUrl?: string; resourceTitle?: string; daysAgo: number;
  // Students (1 to 6) who mark it helpful. Never its author.
  helpfulFrom: number[];
};

export const SEED_POSTS: SeedPost[] = [
  {
    id: "demo-advice-cmps271-1", author: 1, isAnonymous: false, scope: { kind: "COURSE" }, daysAgo: 24, helpfulFrom: [2, 3, 4, 5, 6],
    title: "How the final works, and how to prepare for it",
    body: "The final is about 50 multiple-choice and true/false questions in 90 minutes on Moodle, so you have under two minutes per question. "
      + "Go through every past final you can find: many questions come back almost word for word, so understanding why each answer is right pays off twice. "
      + "Read options like \"All of the above\" and \"None of the above\" slowly, because one wrong statement among the others changes the answer. "
      + "Answer the quick definition questions first and flag the long scenario ones for a second pass.",
  },
  {
    id: "demo-advice-cmps271-2", author: 2, isAnonymous: true, scope: { kind: "EXAM", final: "newest" }, daysAgo: 20, helpfulFrom: [1, 3, 4, 5],
    title: "Security questions: know the differences, not just the names",
    body: "Most security questions test whether you can tell similar ideas apart. Symmetric encryption uses one shared key and is fast; asymmetric uses a public and a private key and solves key exchange. "
      + "Signing is done with the sender's private key and checked with their public key, which proves who sent it, not that it is secret. "
      + "Federated authentication means another identity provider vouches for the user, as in single sign-on. "
      + "For attacks, link each one to its fix: XSS to output encoding, SQL injection to parameterized queries, and session hijacking to HTTPS and secure, HttpOnly cookies.",
    resourceUrl: "https://owasp.org/www-project-top-ten/", resourceTitle: "OWASP Top 10",
  },
  {
    id: "demo-advice-cmps271-3", author: 3, isAnonymous: false, scope: { kind: "TOPIC", topic: "Microservices" }, daysAgo: 17, helpfulFrom: [1, 2, 6],
    title: "Microservices: four ideas that keep coming up",
    body: "Be sure you can explain why services should be stateless: any instance can handle any request, so you can scale out and replace instances freely. "
      + "In choreography, services react to each other's events with no central coordinator; in orchestration, one service tells the others what to do. "
      + "A circuit breaker stops calling a failing service for a while so the failure does not spread. "
      + "Eventual consistency means data in different services can disagree for a short time and then converge, which is the price of not sharing one database.",
  },
  {
    id: "demo-advice-cmps271-4", author: 4, isAnonymous: false, scope: { kind: "TOPIC", topic: "Software Testing" }, daysAgo: 14, helpfulFrom: [1, 5],
    title: "Testing: TDD, test levels, and what coverage really means",
    body: "Learn the TDD cycle as red, green, refactor: write a failing test, write just enough code to pass it, then clean up. "
      + "Know the levels apart: unit tests check one piece in isolation, integration tests check pieces together, system tests check the whole product, and acceptance tests check it against the requirements. "
      + "Statement coverage and branch coverage are not the same, and 100% coverage still does not prove the code is correct, which is a classic true/false question.",
  },
  {
    id: "demo-advice-cmps271-5", author: 5, isAnonymous: false, scope: { kind: "SESSION" }, daysAgo: 11, helpfulFrom: [6],
    title: "DevOps and containers in one evening",
    body: "Continuous integration means every change is merged often and built and tested automatically, so problems show up early. "
      + "Continuous delivery keeps the code always ready to release, and continuous deployment releases every change that passes. "
      + "For containers, remember that they share the host's kernel and are lighter than virtual machines, and that an image is the template while a container is a running instance of it.",
    resourceUrl: "https://docs.docker.com/get-started/", resourceTitle: "Docker: Get started",
  },
  {
    id: "demo-advice-cmps271-6", author: 1, isAnonymous: true, scope: { kind: "EXAM", final: "oldest" }, daysAgo: 9, helpfulFrom: [3],
    title: "Cloud service models: who manages what",
    body: "Draw a table of what you manage and what the provider manages. With IaaS you get virtual machines and manage the operating system up; with PaaS you deploy code and the platform runs it; with SaaS you just use finished software. "
      + "Questions often describe a scenario and ask which model it is, so practice with examples rather than definitions.",
  },
  {
    id: "demo-advice-cmps271-7", author: 2, isAnonymous: false, scope: { kind: "COURSE" }, daysAgo: 6, helpfulFrom: [],
    title: "Agile and Scrum: roles, events, artifacts",
    body: "Make a one-page sheet with the three Scrum roles, the events, and the artifacts, and what each one is for. "
      + "Know that the product owner manages the product backlog, the team chooses what goes into a sprint, and a sprint review is different from a retrospective. "
      + "The Agile Manifesto values are short enough to memorize, and questions sometimes quote them.",
  },
  {
    id: "demo-advice-cmps271-8", author: 3, isAnonymous: true, scope: { kind: "COURSE" }, daysAgo: 3, helpfulFrom: [],
    title: "Turn your notes into quick questions",
    body: "Since the final is all short questions, studying by rereading slides is slow. "
      + "Turn each lecture into ten true/false or multiple-choice questions of your own, then swap them with a friend. "
      + "Time yourself on a full past final at least once so 90 minutes does not surprise you.",
  },
];

export type SeedComment = { id: string; adviceId: string; author: number; body: string; minutesAfter: number };
export const SEED_COMMENTS: SeedComment[] = [
  { id: "demo-advice-comment-cmps271-1", adviceId: "demo-advice-cmps271-1", author: 6, minutesAfter: 180, body: "The past finals tip helped me the most. Doing them under a timer made the real one feel familiar." },
  { id: "demo-advice-comment-cmps271-2", adviceId: "demo-advice-cmps271-1", author: 1, minutesAfter: 300, body: "Glad it helped! Also keep a list of the questions you got wrong and redo them the day before." },
  { id: "demo-advice-comment-cmps271-3", adviceId: "demo-advice-cmps271-3", author: 5, minutesAfter: 240, body: "Thanks, the choreography versus orchestration comparison finally made sense to me." },
  { id: "demo-advice-comment-cmps271-4", adviceId: "demo-advice-cmps271-2", author: 4, minutesAfter: 120, body: "Linking each attack to its fix is a great way to remember them." },
];

// ---------- Checks with the app's own rules ----------

// The same checks publishAdvice() and addAdviceComment() make before saving (scopes are checked against the database by
// the script, with the app's resolveScope()). Returns the problems found, empty when everything passes.
export function contentProblems(posts: SeedPost[] = SEED_POSTS, comments: SeedComment[] = SEED_COMMENTS) {
  const problems: string[] = [];
  for (const post of posts) {
    const title = collapseSpaces(post.title);
    const body = cleanAdviceBody(post.body);
    if (!hasReadableText(title) || title.length > ADVICE_TITLE_MAX_LENGTH) problems.push(`${post.id}: title`);
    if (!hasReadableText(body) || body.length > ADVICE_BODY_MAX_LENGTH) problems.push(`${post.id}: body`);
    if (title !== post.title || body !== post.body) problems.push(`${post.id}: not in its saved form`);
    const link = parseResourceLink(post.resourceUrl ?? "");
    if (!link.ok || (post.resourceUrl && link.url !== post.resourceUrl)) problems.push(`${post.id}: link`);
    if ((post.resourceTitle ?? "").length > ADVICE_LINK_TITLE_MAX_LENGTH || (post.resourceTitle && !post.resourceUrl)) problems.push(`${post.id}: link name`);
    if (post.helpfulFrom.includes(post.author)) problems.push(`${post.id}: marked helpful by its own author`);
    if (new Set(post.helpfulFrom).size !== post.helpfulFrom.length) problems.push(`${post.id}: a student marks it twice`);
  }
  for (const comment of comments) {
    const body = cleanAdviceBody(comment.body);
    if (!hasReadableText(body) || body.length > ADVICE_COMMENT_MAX_LENGTH || body !== comment.body) problems.push(`${comment.id}: body`);
    if (!posts.some(post => post.id === comment.adviceId)) problems.push(`${comment.id}: no such post`);
  }
  return problems;
}

// ---------- Plan ----------

export type FinalPaper = { id: string; title: string; year: number | null; termId: string | null; termName: string | null };
export type AdviceSeedContext = {
  courseId: string; courseCode: string;
  // Published Final papers of the course, any order.
  finals: FinalPaper[];
  // Topics of the course's published files, as stored.
  publishedTopics: string[];
  now: Date;
};
export type ExistingAdviceSeed = {
  users: { id: string; email: string }[];
  adviceIds: string[];
  votes: { adviceId: string; userId: string }[];
  commentIds: string[];
};

// A post's scope as the app stores it; the script confirms each one with resolveScope() before writing.
export type PlannedScope = { kind: "COURSE" | "EXAM" | "SESSION" | "TOPIC"; value: string; label: string; fellBack?: string };
export type PlannedPost = SeedPost & { scopePlan: PlannedScope; authorId: string; createdAt: Date };
export type AdviceSeedPlan = {
  users: { add: SeedStudent[]; skip: SeedStudent[] };
  posts: { add: PlannedPost[]; skip: SeedPost[] };
  votes: { add: { adviceId: string; userId: string }[]; skip: number };
  comments: { add: (SeedComment & { authorId: string; createdAt: Date })[]; skip: SeedComment[] };
  // Reasons the plan can't be written; --yes refuses while there are any.
  blocked: string[];
};

const studentId = (n: number) => SEED_STUDENTS[n - 1].id;

export function planAdviceSeed(existing: ExistingAdviceSeed, context: AdviceSeedContext): AdviceSeedPlan {
  const plan: AdviceSeedPlan = { users: { add: [], skip: [] }, posts: { add: [], skip: [] }, votes: { add: [], skip: 0 }, comments: { add: [], skip: [] }, blocked: [] };
  plan.blocked.push(...contentProblems());

  const userIds = new Set(existing.users.map(user => user.id));
  for (const student of SEED_STUDENTS) {
    const other = existing.users.find(user => user.email.toLowerCase() === student.email && user.id !== student.id);
    if (other) plan.blocked.push(`${student.email} belongs to another account`);
    else if (userIds.has(student.id)) plan.users.skip.push(student);
    else plan.users.add.push(student);
  }

  // Finals by year (then title), so "newest" and "oldest" are stable.
  const finals = [...context.finals].sort((a, b) => (a.year ?? 0) - (b.year ?? 0) || a.title.localeCompare(b.title));
  const newest = finals.at(-1);
  const oldest = finals[0];
  const topics = new Map(context.publishedTopics.map(topic => [topicKeyOf(topic), collapseSpaces(topic)]));
  const scopeOf = (intent: ScopeIntent): PlannedScope | string => {
    if (intent.kind === "COURSE") return { kind: "COURSE", value: "", label: context.courseCode };
    if (intent.kind === "EXAM") {
      const paper = intent.final === "newest" ? newest : oldest;
      return paper ? { kind: "EXAM", value: paper.id, label: paper.title } : "no published Final paper for the Exam posts";
    }
    if (intent.kind === "SESSION") {
      const paper = [...finals].reverse().find(item => item.termId);
      return paper?.termId ? { kind: "SESSION", value: paper.termId, label: paper.termName ?? "" } : "no published Final with a term for the Session post";
    }
    const topic = topics.get(topicKeyOf(intent.topic));
    return topic
      ? { kind: "TOPIC", value: topic, label: topic }
      : { kind: "COURSE", value: "", label: context.courseCode, fellBack: `no published file has the topic "${intent.topic}"` };
  };

  const adviceIds = new Set(existing.adviceIds);
  for (const post of SEED_POSTS) {
    // Already there: left as it is, so its scope is not looked at again.
    if (adviceIds.has(post.id)) {
      plan.posts.skip.push(post);
      continue;
    }
    const scope = scopeOf(post.scope);
    if (typeof scope === "string") {
      plan.blocked.push(`${post.id}: ${scope}`);
      continue;
    }
    plan.posts.add.push({ ...post, scopePlan: scope, authorId: studentId(post.author), createdAt: new Date(context.now.getTime() - post.daysAgo * 86_400_000) });
  }

  const voted = new Set(existing.votes.map(vote => `${vote.adviceId} ${vote.userId}`));
  for (const post of SEED_POSTS) {
    for (const n of post.helpfulFrom) {
      const vote = { adviceId: post.id, userId: studentId(n) };
      if (voted.has(`${vote.adviceId} ${vote.userId}`)) plan.votes.skip++;
      else plan.votes.add.push(vote);
    }
  }

  const commentIds = new Set(existing.commentIds);
  for (const comment of SEED_COMMENTS) {
    if (commentIds.has(comment.id)) {
      plan.comments.skip.push(comment);
      continue;
    }
    const post = SEED_POSTS.find(item => item.id === comment.adviceId)!;
    const createdAt = new Date(context.now.getTime() - post.daysAgo * 86_400_000 + comment.minutesAfter * 60_000);
    plan.comments.add.push({ ...comment, authorId: studentId(comment.author), createdAt });
  }
  return plan;
}
