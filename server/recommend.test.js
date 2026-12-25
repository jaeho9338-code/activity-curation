import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPrevious, handleRecommend, parsePicks } from "./recommend.js";

test("이어 말하기의 앞 조건은 아는 칸만 모양을 맞춰 받는다", () => {
  const p = cleanPrevious({ profile: { region: "부산", grade: 3, excludeKeywords: ["서포터즈", 5, {}], bigOnly: "yes", hack: "x", intent: "가".repeat(999) }, shownIds: ["a", null] });
  assert.equal(p.profile.region, "부산");
  assert.deepEqual(p.profile.excludeKeywords, ["서포터즈"]);
  assert.equal(p.profile.bigOnly, false);
  assert.ok(!("hack" in p.profile));
  assert.equal(p.profile.intent.length, 400);
  assert.deepEqual(p.shownIds, ["a"]);
  assert.equal(cleanPrevious(undefined), null);
  assert.equal(cleanPrevious({ profile: "x" }), null);
});

test("빈 문장·너무 긴 문장은 AI를 부르지 않고 돌려보낸다", async () => {
  assert.equal((await handleRecommend({}, null))[0], 400);
  assert.equal((await handleRecommend({ prompt: { a: 1 } }, null))[0], 400);
  assert.equal((await handleRecommend({ prompt: "가".repeat(501) }, null))[0], 400);
});

test("끊긴 JSON에서도 완성된 추천은 살린다", () => {
  assert.deepEqual(parsePicks('{"picks": [{"index": 3, "reason": "a \\"b\\""}, {"index": 4, "reas'), [{ index: 3, reason: 'a "b"' }]);
});
