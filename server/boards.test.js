import { test } from "node:test";
import assert from "node:assert/strict";
import { isBoardNotice, titleDeadline, isStaleBoardPost } from "./boards.js";

test("발표·설문·점검 글은 공지, 모집 글은 아님", () => {
  for (const t of [
    "청년몽땅정보통 댓글 이벤트 당첨자 발표", "2027년 서울영커리언스 인턴십 참여기업 선정 결과 안내(게시)",
    "<2026년 서울 영테크 홈페이지> 만족도 조사 참여 안내", "2025년 도시농업 체험수기 공모결과",
    "청년지원사업 관련 공무원 사칭 사례 주의 안내", "청춘센터 소장 도서 목록", "2027년도 부산형 생활임금제 알림",
    "서울청년문화패스 신청 일시 중단 안내 (11.20.(금) 20:00)", "2026 청년 면접비 지원사업 선착순 마감 완료 안내", "[모집공고] 2027년 서울영커리언스 인턴십 참여기업 모집 수정 공고",
  ]) assert.ok(isBoardNotice(t), t);
  for (const t of [
    "「2026년 서울영커리언스 인턴십」여름학기 참여자 모집(~5. 8.(금))", "2026 대구청년학교 딴길 학생 모집 안내",
    "제7회 부울경 ICT 창업 아이디어 경진대회 참가자 모집", "경북 일·생활균형지원센터 [워라밸 서포터즈] 모집",
  ]) assert.ok(!isBoardNotice(t), t);
});

test("제목에서 마감일을 읽는다", () => {
  assert.equal(titleDeadline("2025년 청년인생설계학교 3기 참여자 모집(~9. 15.(월))", "2025-08-20"), "2025-09-15");
  assert.equal(titleDeadline("AI 성장권 우선접수｜12. 21.~1. 15.", "2026-12-22"), "2027-01-15");
  assert.equal(titleDeadline("MODUCON 2026 서포터즈 모집 (~10/22)", "2026-10-01"), "2026-10-22");
  assert.equal(titleDeadline("툴디 서포터즈 15기 모집(~27/1/10)", "2026-12-20"), "2027-01-10");
  assert.equal(titleDeadline("모집(2026.12.1.~2026.12.31.)", "2026-11-20"), "2026-12-31");
  assert.equal(titleDeadline("사람유두종바이러스 예방접종 25~26세 지원 안내", "2026-12-01"), null);
  assert.equal(titleDeadline("2026년 서울청년문화패스 11~12회차 접수 일정", "2026-12-01"), null);
  assert.equal(titleDeadline("청년 모집", "2026-12-01"), null);
});

test("마감 모르는 게시글은 60일 뒤 내린다", () => {
  const row = { source: "부산청년플랫폼", deadline: null, posted_at: "2026-10-01" };
  assert.ok(isStaleBoardPost(row, "2026-12-25"));
  assert.ok(!isStaleBoardPost(row, "2026-11-30")); // 정확히 60일
  assert.ok(!isStaleBoardPost({ ...row, deadline: "2027-01-01" }, "2026-12-25"));
  assert.ok(!isStaleBoardPost({ ...row, source: "온통청년" }, "2026-12-25"));
});
