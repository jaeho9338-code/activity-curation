import { test } from "node:test";
import assert from "node:assert/strict";
import { planSync, findMissing, isComplete } from "./sync.js";

const today = "2026-12-25";
const row = (o) => ({ title: "부산 마케팅 서포터즈 모집", org: "부산시", source: "링커리어", category: "대외활동", url: "u1", deadline: "2027-01-10", posted_at: "2026-12-20", eligibility: { regions: [], majorCorp: false, text: "" }, ...o });

test("새 공고는 넣고, 이미 있고 그대로면 아무것도 안 한다", () => {
  assert.equal(planSync([], [row()], today).inserts.length, 1);
  const p = planSync([{ id: 1, ...row() }], [row()], today);
  assert.deepEqual([p.inserts.length, p.updates.length, p.removes.length], [0, 0, 0]);
});

test("마감 연장·분류 변경은 고친다", () => {
  const p = planSync([{ id: 1, ...row() }], [row({ deadline: "2027-02-01", category: "체험단" })], today);
  assert.equal(p.updates[0].deadline, "2027-02-01");
  assert.equal(p.updates[0].category, "체험단");
});

test("원문이 마감되면 DB에서 지우고, 새로 넣지도 않는다", () => {
  assert.deepEqual(planSync([{ id: 7, ...row() }], [row({ closed: true })], today).removes.map((r) => r.id), [7]);
  assert.equal(planSync([], [row({ deadline: "2026-12-24" })], today).inserts.length, 0);
  assert.equal(planSync([], [row({ deadline: today })], today).inserts.length, 1); // 오늘 마감은 아직 유효
  assert.ok(!("closed" in planSync([], [row({ closed: false })], today).inserts[0])); // DB에 없는 칸
});

test("이름이 같아도 지역이 다른 정책은 둘 다 넣는다", () => {
  const a = row({ source: "온통청년", title: "청년 월세 지원", org: "부산광역시", url: "a", deadline: "2026-12-31" });
  const b = { ...a, org: "대구광역시", url: "b" };
  assert.equal(planSync([], [a, b, { ...a, url: "c" }], today).inserts.length, 2);
});

test("다른 소스의 같은 공고는 중복으로 거른다", () => {
  const p = planSync([{ id: 1, ...row({ title: "제24회 KPR 대학생 PR 공모전" }) }], [row({ title: "[KPR] 제24회 KPR 대학생 PR 공모전", source: "콘테스트코리아", url: "u2" })], today);
  assert.equal(p.stats.중복, 1);
});

test("LLM이 채운 자격은 덮지 않는다", () => {
  const e = { grades: [3], regions: [], llmParsed: true, text: "3학년" };
  const p = planSync([{ id: 1, ...row({ eligibility: e }) }], [row({ deadline: "2027-02-01" })], today);
  assert.deepEqual(p.updates[0].eligibility, e);
});

test("목록에서 사라진 공고를 찾되, 절반 넘게 사라지면 소스 오류로 본다", () => {
  const db = Array.from({ length: 100 }, (_, i) => row({ id: i, url: `u${i}` }));
  const urls = db.map((r) => r.url);
  assert.equal(findMissing(db, "링커리어", new Set(urls.slice(10))).length, 10);
  assert.equal(findMissing(db, "링커리어", new Set(urls.slice(0, 10))).length, 0);
  assert.equal(findMissing(db, "온통청년", new Set()).length, 0);
});

test("총 건수만큼 받았을 때만 끝까지 받은 것으로 본다", () => {
  assert.ok(isComplete(4159, 4159));
  assert.ok(!isComplete(4150, 4159));
  assert.ok(isComplete(4150, 4159, 0.01));
  assert.ok(!isComplete(4000, 4159)); // 중간에 끊김
  assert.ok(!isComplete(0, 0)); // 빈 응답
  assert.ok(!isComplete(100, undefined));
});

test("이번 목록에 없는 게시판 알림 글도 지우고, 모집 글은 남긴다", () => {
  const b = { ...row(), source: "대구청년센터", category: "지자체", deadline: null };
  const p = planSync([{ ...b, id: 1, url: "x", title: "공간운영단 서류심사 결과 안내" }, { ...b, id: 2, url: "y", title: "청년 강사 모집 안내" }], [], today);
  assert.deepEqual(p.removes.map((r) => r.id), [1]);
});
