import { describe, expect, it } from "vitest";
import {
  contentProblems, planAdviceSeed, SEED_COMMENTS, SEED_POSTS, SEED_STUDENTS, type AdviceSeedContext, type AdviceSeedPlan, type ExistingAdviceSeed,
} from "@/prisma/demo/advice-cmps271";
import { ADVICE_BODY_MAX_LENGTH, ADVICE_TITLE_MAX_LENGTH, parseResourceLink } from "@/lib/advice-rules";
import { ADVICE_COMMENT_MAX_LENGTH } from "@/lib/advice-comment-rules";

// The demo advice for CMPS271 (`npm run db:seed-demo -- --advice-cmps271`): its content passes the app's advice rules,
// the scopes, the helpful-mark spread, and that a second run adds nothing.

const now = new Date("2026-12-03T12:00:00Z");
// What live CMPS271 will hold: two published Finals, Fall 2024 (Software Testing) and Fall 2025 (Microservices).
const context: AdviceSeedContext = {
  courseId: "course-271", courseCode: "CMPS271", now,
  finals: [
    { id: "final-2025", title: "Final Exam", year: 2025, termId: "term-fall", termName: "Fall" },
    { id: "final-2024", title: "Final Exam", year: 2024, termId: "term-fall", termName: "Fall" },
  ],
  publishedTopics: ["Microservices", "Software  testing"],
};
const empty: ExistingAdviceSeed = { users: [], adviceIds: [], votes: [], commentIds: [] };
// The database after a plan was written.
const afterWriting = (plan: AdviceSeedPlan, before: ExistingAdviceSeed = empty): ExistingAdviceSeed => ({
  users: [...before.users, ...plan.users.add.map(student => ({ id: student.id, email: student.email }))],
  adviceIds: [...before.adviceIds, ...plan.posts.add.map(post => post.id)],
  votes: [...before.votes, ...plan.votes.add],
  commentIds: [...before.commentIds, ...plan.comments.add.map(comment => comment.id)],
});
const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-Z"])/).length;

describe("CMPS271 demo advice content", () => {
  it("has 6 demo students, 8 posts from students 1 to 5, and 2 or 3 anonymous posts", () => {
    expect(SEED_STUDENTS).toHaveLength(6);
    for (const student of SEED_STUDENTS) {
      expect(student.id).toMatch(/^demo-/);
      expect(student.email).toMatch(/^[a-z.]+@demo\.upcomer\.test$/);
    }
    expect(new Set(SEED_STUDENTS.map(student => student.email)).size).toBe(6);
    expect(SEED_POSTS).toHaveLength(8);
    expect(new Set(SEED_POSTS.map(post => post.author))).toEqual(new Set([1, 2, 3, 4, 5]));
    const anonymous = SEED_POSTS.filter(post => post.isAnonymous).length;
    expect(anonymous).toBeGreaterThanOrEqual(2);
    expect(anonymous).toBeLessThanOrEqual(3);
    for (const post of SEED_POSTS) expect(post.id).toMatch(/^demo-advice-cmps271-\d$/);
  });

  it("passes the app's own advice and reply rules", () => {
    expect(contentProblems()).toEqual([]);
    for (const post of SEED_POSTS) {
      expect(post.title.length).toBeLessThanOrEqual(ADVICE_TITLE_MAX_LENGTH);
      expect(post.body.length).toBeLessThanOrEqual(ADVICE_BODY_MAX_LENGTH);
      expect(sentences(post.body), post.id).toBeGreaterThanOrEqual(2);
      expect(sentences(post.body), post.id).toBeLessThanOrEqual(6);
    }
    for (const comment of SEED_COMMENTS) expect(comment.body.length).toBeLessThanOrEqual(ADVICE_COMMENT_MAX_LENGTH);
  });

  it("has one or two official https links that the app accepts", () => {
    const linked = SEED_POSTS.filter(post => post.resourceUrl);
    expect(linked.length).toBeGreaterThanOrEqual(1);
    expect(linked.length).toBeLessThanOrEqual(2);
    for (const post of linked) expect(parseResourceLink(post.resourceUrl!)).toEqual({ ok: true, url: post.resourceUrl });
  });

  it("finds a problem the app would refuse", () => {
    const bad = { ...SEED_POSTS[0], id: "bad", title: " ", resourceUrl: "http://example.com", helpfulFrom: [1] };
    expect(contentProblems([bad], [{ ...SEED_COMMENTS[0], body: "x".repeat(ADVICE_COMMENT_MAX_LENGTH + 1) }])).toEqual([
      "bad: title", "bad: not in its saved form", "bad: link", "bad: marked helpful by its own author", `${SEED_COMMENTS[0].id}: body`, `${SEED_COMMENTS[0].id}: no such post`,
    ]);
  });

  it("has 3 or 4 short replies", () => {
    expect(SEED_COMMENTS.length).toBeGreaterThanOrEqual(3);
    expect(SEED_COMMENTS.length).toBeLessThanOrEqual(4);
  });
});

describe("planAdviceSeed", () => {
  it("adds everything to a course without the demo advice", () => {
    const plan = planAdviceSeed(empty, context);
    expect(plan.blocked).toEqual([]);
    expect(plan.users.add).toHaveLength(6);
    expect(plan.posts.add).toHaveLength(8);
    expect(plan.comments.add).toHaveLength(SEED_COMMENTS.length);
  });

  it("spreads the posts over the whole course, both Finals, the session, and the two topics", () => {
    const scopes = planAdviceSeed(empty, context).posts.add.map(post => post.scopePlan);
    const count = (kind: string) => scopes.filter(scope => scope.kind === kind).length;
    expect([count("COURSE"), count("EXAM"), count("SESSION"), count("TOPIC")]).toEqual([3, 2, 1, 2]);
    expect(new Set(scopes.filter(scope => scope.kind === "EXAM").map(scope => scope.value))).toEqual(new Set(["final-2025", "final-2024"]));
    expect(scopes.find(scope => scope.kind === "SESSION")).toMatchObject({ value: "term-fall", label: "Fall" });
    // Topics are matched the way the app matches them (spacing and case ignored) and stored as the file has them.
    expect(scopes.filter(scope => scope.kind === "TOPIC").map(scope => scope.value).sort()).toEqual(["Microservices", "Software testing"]);
    expect(scopes.every(scope => !scope.fellBack)).toBe(true);
  });

  it("gives the posts 5, 4, 3, 2, 1, 1, 0 and 0 helpful marks, never from their own author", () => {
    const plan = planAdviceSeed(empty, context);
    const perPost = SEED_POSTS.map(post => plan.votes.add.filter(vote => vote.adviceId === post.id).length);
    expect(perPost).toEqual([5, 4, 3, 2, 1, 1, 0, 0]);
    const author = new Map(plan.posts.add.map(post => [post.id, post.authorId]));
    for (const vote of plan.votes.add) expect(vote.userId).not.toBe(author.get(vote.adviceId));
    expect(new Set(plan.votes.add.map(vote => `${vote.adviceId} ${vote.userId}`)).size).toBe(plan.votes.add.length);
  });

  it("dates the posts in the past and each reply after its post", () => {
    const plan = planAdviceSeed(empty, context);
    for (const post of plan.posts.add) expect(post.createdAt.getTime()).toBeLessThan(now.getTime());
    const posted = new Map(plan.posts.add.map(post => [post.id, post.createdAt.getTime()]));
    for (const comment of plan.comments.add) {
      expect(comment.createdAt.getTime()).toBeGreaterThan(posted.get(comment.adviceId)!);
      expect(comment.createdAt.getTime()).toBeLessThan(now.getTime());
    }
  });

  it("adds nothing on a second run", () => {
    const first = planAdviceSeed(empty, context);
    const second = planAdviceSeed(afterWriting(first), context);
    expect([second.users.add, second.posts.add, second.votes.add, second.comments.add].map(list => list.length)).toEqual([0, 0, 0, 0]);
    expect([second.users.skip.length, second.posts.skip.length, second.votes.skip, second.comments.skip.length]).toEqual([6, 8, 16, SEED_COMMENTS.length]);
    expect(second.blocked).toEqual([]);
  });

  it("adds only what is missing after a partial run", () => {
    const first = planAdviceSeed(empty, context);
    const partial: ExistingAdviceSeed = { users: first.users.add.slice(0, 2), adviceIds: ["demo-advice-cmps271-1"], votes: first.votes.add.slice(0, 3), commentIds: [] };
    const plan = planAdviceSeed(partial, context);
    expect(plan.users.add.map(student => student.id)).toEqual(SEED_STUDENTS.slice(2).map(student => student.id));
    expect(plan.posts.add.map(post => post.id)).not.toContain("demo-advice-cmps271-1");
    expect(plan.posts.add).toHaveLength(7);
    expect(plan.votes.add).toHaveLength(13);
  });

  it("refuses without a published Final, and falls back to the whole course for a topic no file has", () => {
    const plan = planAdviceSeed(empty, { ...context, finals: [], publishedTopics: ["Microservices"] });
    expect(plan.blocked).toEqual([
      "demo-advice-cmps271-2: no published Final paper for the Exam posts",
      "demo-advice-cmps271-5: no published Final with a term for the Session post",
      "demo-advice-cmps271-6: no published Final paper for the Exam posts",
    ]);
    const testing = plan.posts.add.find(post => post.id === "demo-advice-cmps271-4")!;
    expect(testing.scopePlan).toEqual({ kind: "COURSE", value: "", label: "CMPS271", fellBack: 'no published file has the topic "Software Testing"' });
  });

  it("refuses when a demo email belongs to another account", () => {
    const plan = planAdviceSeed({ ...empty, users: [{ id: "someone-real", email: SEED_STUDENTS[0].email }] }, context);
    expect(plan.blocked).toEqual([`${SEED_STUDENTS[0].email} belongs to another account`]);
    expect(plan.users.add).toHaveLength(5);
  });
});
