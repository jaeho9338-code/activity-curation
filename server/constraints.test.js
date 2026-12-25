import { test } from "node:test";
import assert from "node:assert/strict";
import { applyConstraints, applyWithFallback } from "./constraints.js";

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const items = [
  { id: 1, title: "삼성 대학생 서포터즈 모집", org: "삼성전자", category: "대외활동", deadline: day(30), eligibility: { majorCorp: true } },
  { id: 2, title: "선크림 인스타그램 체험단", org: "뷰티샵", category: "체험단", deadline: day(30), eligibility: {} },
  { id: 3, title: "부산 청년 마케팅 프로젝트", org: "부산시", category: "지자체", deadline: day(5), eligibility: {} },
  { id: 4, title: "유기견 봉사단 모집", org: "멍발자국", category: "봉사", deadline: null, eligibility: {} },
  { id: 5, title: "CJ 마케팅 챌린지", org: "CJ", category: "대외활동", deadline: day(20), eligibility: { majorCorp: true } },
];
const ids = (r) => r.map((x) => x.id);

test("혜택·체험단은 직접 찾을 때만 나온다", () => {
  assert.deepEqual(ids(applyConstraints(items, {})), [1, 3, 4, 5]);
  assert.deepEqual(ids(applyConstraints(items, { categories: ["체험단"] })), [2]);
});

test("카테고리를 여러 개 찾을 수 있다", () => {
  assert.deepEqual(ids(applyConstraints(items, { categories: ["대외활동", "봉사"] })), [1, 4, 5]);
});

test("필수 단어로 너무 적게 남으면 풀어 준다", () => {
  const r = applyWithFallback(items, { includeKeywords: ["해외 탐방"] });
  assert.deepEqual(ids(r.items), [1, 3, 4, 5]);
  assert.deepEqual(r.relaxed, ["해외 탐방"]);
  assert.deepEqual(applyWithFallback(items, { excludeKeywords: ["서포터즈"] }).relaxed, []);
});

test("뺄 카테고리·뺄 단어", () => {
  assert.deepEqual(ids(applyConstraints(items, { excludeCategories: ["봉사"], excludeKeywords: ["서포터즈"] })), [3, 5]);
});

test("꼭 들어갈 단어는 하나라도 있어야 통과(대소문자 무시)", () => {
  assert.deepEqual(ids(applyConstraints(items, { includeKeywords: ["마케팅"] })), [3, 5]);
  assert.deepEqual(ids(applyConstraints(items, { includeKeywords: ["cj"] })), [5]);
});

test("마감까지 최소 남은 날: 상시는 통과, 임박은 제외", () => {
  assert.deepEqual(ids(applyConstraints(items, { minDaysLeft: 14 })), [1, 4, 5]);
});

test("대기업만", () => {
  assert.deepEqual(ids(applyConstraints(items, { bigOnly: true })), [1, 5]);
});

test("규모 표현은 필수 단어로 쓰지 않는다(대기업만 -> bigOnly)", () => {
  assert.deepEqual(ids(applyConstraints(items, { includeKeywords: ["대기업"], bigOnly: true })), [1, 5]);
});
