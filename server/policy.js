// 온통청년·지자체 공고를 '신청해서 참여하는 활동'(지자체)과 '받는 혜택'(혜택)으로 나눈다.
// 월세·보험·대출 같은 혜택이 전체의 70%라 '지원 가능' 칸을 다 채웠다(사용자 결정 2026-12: 혜택은 따로, 기본 꺼짐).
const SCHOLARSHIP = /장학(금|생|사업)|학자금|등록금/;
const BENEFIT = /지원금|장려금|수당|월세|전세|전월세|임차|임대|이자|대출|융자|보험|주택|주거|이사비|응시료|급여|통장|공제|바우처|검진|접종|할인|쿠폰|카드|패스|보증|감면|정착금|장려|비용|구입비|교통비|생활비|상담|무이자|축하금|부담\s*완화|정장\s*대여/;
const ACTIVITY = /모집|참가|참여자|공모|교육생|수강생|훈련생|서포터즈|기자단|멘토|멘티|캠프|봉사|아카데미|사관학교|인턴|일경험|직무\s*(실습|체험)|네트워크|협의체|위원|대회|경진|해커톤|콘테스트|페스티벌|강좌|클래스|특강|탐방|원정대|교류|연수|파견|챌린지|양성|프로그램/;
// 기관이 시설·제도를 꾸리는 사업. 개인이 신청할 게 없어 활동으로 안 본다(모집이라고 적힌 것만 예외).
const ADMIN = /센터\s*운영|회관\s*운영|위원회|활성화|내실화|유지보수|구축|조성|제도|통계|체계|정보통|간담회|국정|웰컴|역량강화\s*지원|활동\s*지원|혁신지구|중점대학/;
const ACTIVITY_MCLS = /청년참여|청년국제교류|온라인교육|온·오프라인교육/;

export function policyCategory(title, mclsfNm = "") {
  const t = title || "";
  if (SCHOLARSHIP.test(t)) return "장학";
  if (ADMIN.test(t) && !/모집/.test(t)) return "혜택";
  if (ACTIVITY.test(t) && !BENEFIT.test(t)) return "지자체";
  if (BENEFIT.test(t)) return "혜택";
  return ACTIVITY_MCLS.test(mclsfNm) ? "지자체" : "혜택";
}

// 게시판 글은 모집 공고가 기본이라, 혜택이 분명할 때만 혜택으로 보낸다.
export function boardCategory(title) {
  const t = title || "";
  if (SCHOLARSHIP.test(t)) return "장학";
  return BENEFIT.test(t) && !ACTIVITY.test(t) ? "혜택" : "지자체";
}
