import { test } from "node:test";
import assert from "node:assert/strict";
import { policyCategory, boardCategory } from "./policy.js";

test("혜택과 활동을 나눈다", () => {
  for (const [t, m] of [
    ["군복무 청년 상해보험 지원", ""], ["2026년 청년 월세 지원사업", "전월세 및 주거급여 지원"], ["청년 미래이음 대출", ""],
    ["2026년 속초시 취업자격증 응시료 지원 사업", "취업"], ["청년센터 운영", "정책인프라구축"], ["천원의 아침밥 지원", "건강"],
    ["부산광역시 청년정책조정위원회 운영", "청년참여"], ["청년 커뮤니티 활성화 지원", "청년참여"],
    ["청년 자산관리 주치의제 (1:1 재무상담)", ""],
  ]) assert.equal(policyCategory(t, m), "혜택", t);
  for (const [t, m] of [
    ["GCC사관학교 3기 교육생 모집", "온·오프라인교육"], ["WFK KOICA 일반봉사단", "청년국제교류"], ["경기도 대학생 드림링크 직무실습", "취업"],
    ["(채용연계) 글로컬테크아카데미 2기 모집", "미래역량강화"], ["춘천시 청년네트워크 운영", "청년참여"], ["6070청춘공작소", "청년참여"],
  ]) assert.equal(policyCategory(t, m), "지자체", t);
});

test("장학은 제목에 장학·학자금이 있을 때만", () => {
  assert.equal(policyCategory("2026년 봄내장학생 선발", "교육비지원"), "장학");
  assert.equal(policyCategory("대학생 학자금대출 이자 지원", "교육비지원"), "장학");
  assert.notEqual(policyCategory("오픈마이크 2기", "교육비지원"), "장학");
  assert.notEqual(policyCategory("[남구] NCS 무료 강의", "교육비지원"), "장학");
});

test("게시판은 모집이 기본", () => {
  assert.equal(boardCategory("2026 대구청년학교 딴길 '계절학기' 참여 안내"), "지자체");
  assert.equal(boardCategory("사람유두종바이러스(HPV) 예방접종 25~26세 지원 안내"), "혜택");
  assert.equal(boardCategory("2026년 제2회 대학(원)생 학자금 대출 이자 지원"), "장학");
});
