// 여러 화면이 함께 쓰는 상수. 한 곳에 두고 import 해서 중복을 막는다.
export const CATEGORIES = ["대외활동", "공모전", "장학", "지자체", "봉사", "체험단", "혜택"];
// 처음엔 꺼 두는 카테고리. 월세·보험 같은 혜택과 제품 홍보성 체험단이 목록을 채워서 따로 켜서 본다(사용자 결정 2026-12).
export const DEFAULT_OFF = ["체험단", "혜택"];
// 화면에 보이는 이름이 DB 값과 다른 것.
const LABELS = { 체험단: "체험단·홍보", 혜택: "지원금·혜택" };
export const categoryLabel = (c) => LABELS[c] || c;
export const DEFAULT_PROFILE = { grade: null, major: null, region: null, enrollment: null, income: null, gpa: null };
