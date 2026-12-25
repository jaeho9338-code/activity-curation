import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEnd } from "./daegu_youth.js";

test("접수가 끝나는 날을 마감으로 읽는다(행사 끝나는 날 아님)", () => {
  assert.equal(applyEnd("접수기간 : 2026.09.18.(금)~2026.10.2.(목) 진행기간 : 2026.10.06.(화)~2026.10.14.(수)"), "2026-10-02");
  assert.equal(applyEnd("접수기간 : 2025-02-24 ~ 2025-03-14"), "2025-03-14");
  assert.equal(applyEnd("진행기간 : 2026.06.20(토)"), null);
  assert.equal(applyEnd(""), null);
});
