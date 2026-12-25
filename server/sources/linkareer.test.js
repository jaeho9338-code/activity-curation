import { test } from "node:test";
import assert from "node:assert/strict";
import { isGone } from "./linkareer.js";

const now = Date.parse("2026-12-25T00:00:00Z");
const err = (code) => ({ errors: [{ extensions: { code } }], data: null });
test("삭제·숨김·조기 마감만 끝난 공고로 본다", () => {
  assert.ok(isGone(err("PERMANENTLY_MOVE"), now));
  assert.ok(isGone(err("TEMPORARY_MOVE"), now));
  assert.ok(isGone({ data: { activity: { id: "1", recruitCloseAt: now - 1000 } } }, now));
});
test("서버 오류나 애매한 응답이면 남긴다", () => {
  assert.ok(!isGone(err("INTERNAL_SERVER_ERROR"), now));
  assert.ok(!isGone({ data: { activity: { id: "1", recruitCloseAt: now + 1000 } } }, now));
  assert.ok(!isGone({ data: { activity: { id: "1", recruitCloseAt: null } } }, now));
  assert.ok(!isGone({}, now));
  assert.ok(!isGone(null, now));
});
