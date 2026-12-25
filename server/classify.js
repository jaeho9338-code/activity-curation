// 대외활동 공고를 대외활동·봉사·체험단·동아리로 다시 나눈다.
// 동아리는 수집기가 버린다(사용자 결정 2026-12). 체험단은 지우지 않고 기본 꺼진 카테고리로 보낸다.
import { isClubNoise } from "./noiseFilter.js";

// 기관이 역할을 정해 뽑는 프로그램 신호. 링커리어 '동아리/서포터즈' 유형(2)에서 이게 있으면 대외활동으로 남긴다.
const PROGRAM = /서포터즈|기자단|앰버서더|앰배서더|에디터|리포터|홍보대사|체험단|리뷰단|멘토|인턴|원정대|프로그램|공모|경진|대회|교육|양성|국비|참가자|시민|창업|캠프|챌린지|어워즈|페스티벌|인증/;

// 크루 신호를 덮어도 되는 '역할이 정해진 기관 프로그램' 신호(좁은 판). PROGRAM은 '공모'·'챌린지'까지 넓어서
// "공모전 크루 PLOT 크루원 모집" 같은 사설 크루를 살려 버렸다(2026-12).
const ROLE = /서포터즈|기자단|앰버서더|앰배서더|홍보대사|체험단|리뷰단|멘토|인턴/;

// '부원/멤버' 말고도 크루·밴드·클럽·팀원·창업멤버로 새는 사설 모임.
const CREW = /크루원|크루[\]」』"'\s]*(를\s*)?모집|크루\s*\d+기|밴드|클럽|CLUB|멤버\s*모집|멤버를\s*모집|단원\s*모집|팀원\s*(\d+기\s*)?모집|창업\s*멤버/i;

// 봉사단·봉사자 모집 등 봉사 성격. '봉사' 단어가 제목에 있으면 봉사로 본다.
const VOLUNTEER = /봉사/;

// linkareerType: 링커리어 activityTypeID(2 = 동아리/서포터즈). 다른 소스는 넘기지 않는다.
export function classifyActivity(title, org = "", linkareerType = null) {
  const t = `${title || ""} ${org || ""}`;
  if (isClubNoise(t)) return "동아리";
  if (CREW.test(title || "") && !ROLE.test(title || "")) return "동아리";
  if (VOLUNTEER.test(title || "")) return "봉사";
  if (linkareerType === 2 && !PROGRAM.test(title || "")) return "동아리";
  return "대외활동";
}

// 제품을 써 보고 SNS에 올리는 홍보성 모집(체험단·숏폼 크리에이터 등). 대외활동 목록의 약 15%를 차지했다(2026-12).
// 대기업·공공기관·재단이 여는 것과 기자단은 남긴다.
const PROMO = /체험단|리뷰단|서평단|필사단|리뷰어|크리에이터|숏폼|쇼츠|릴스|UGC|협찬|인플루언서|인스타그램|인스타\s|블로거|블로그|콘플루언서/i;
const PROMO_KEEP = /기자단|공모|봉사|인턴/;
const PUBLIC_ORG = /[시군구도]$|시청|구청|군청|도청|공사|공단|진흥원|재단|센터|박물관|미술관|도서관|교육청|대학교|협회|위원회|연구원|부$|처$|청$/;
export function isBrandPromo(title, org = "", { major = false, orgType = "" } = {}) {
  const t = title || "";
  if (major || !PROMO.test(t) || PROMO_KEEP.test(t)) return false;
  return !/공공기관|비영리|대기업|중견/.test(orgType) && !PUBLIC_ORG.test((org || "").trim());
}
