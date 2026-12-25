// 지자체 공지 게시판(서울·부산·대구·포항) 정리 규칙. 마감일 칸이 없어서 끝난 공고가 '상시'로 영영 남았다
// (306건, 2025년 모집·당첨자 발표·만족도 조사 포함, 2026-12). 제목에서 마감을 읽고, 못 읽으면 60일 뒤 내린다.
export const BOARD_SOURCES = ["서울청년몽땅정보통", "부산청년플랫폼", "대구청년센터", "포항청춘센터"];
export const BOARD_MAX_DAYS = 60;

// 지원하는 글이 아니라 알리기만 하는 글.
const NOTICE = /결과|발표|당첨|선정\s*안내|예비선정|선정자|합격|면접\s*안내|심사|만족도|설문|휴관|목록|가이드북|사칭|주의\s*안내|현황|생활임금|댓글|공론장|필독|이의신청|변동사항|업데이트|시스템\s*점검|일시\s*중단|의견수렴|마감\s*완료|(참여\s*기업|사업장)[^가-힣]*모집|서비스\s*(중단|점검)|Goodbye|기념식/i;
export const isBoardNotice = (title) => NOTICE.test(title || "");

const pad = (n) => String(n).padStart(2, "0");

// 제목 속 "(~9. 15.(월))", "(~10/22)", "12. 21.~1. 15.", "(~27/1/10)"에서 끝 날짜를 읽는다. 없으면 null.
// 연도가 없으면 올린 날 기준으로 정하고, 올린 날보다 한참 앞이면 이듬해로 본다(12월에 올린 '~1. 15.').
export function titleDeadline(title, postedAt) {
  const all = [...(title || "").matchAll(/[~∼～]\s*(?:'?(\d{4}|\d{2})\s*[.\-/년]\s*(?=\d{1,2}\s*[.\-/월]\s*\d))?(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g)];
  if (!all.length) return null;
  const [, y, m, d] = all[all.length - 1];
  if (+m < 1 || +m > 12 || +d < 1 || +d > 31) return null;
  const posted = /^\d{4}-\d{2}-\d{2}/.test(postedAt || "") ? postedAt.slice(0, 10) : new Date().toISOString().slice(0, 10);
  if (y) return `${y.length === 2 ? "20" + y : y}-${pad(m)}-${pad(d)}`;
  const year = +posted.slice(0, 4);
  const same = `${year}-${pad(m)}-${pad(d)}`;
  return (new Date(posted) - new Date(same)) / 86400000 > 180 ? `${year + 1}-${pad(m)}-${pad(d)}` : same;
}

// 마감을 모르는 게시글이 올라온 지 60일이 넘었으면 끝난 것으로 본다.
export function isStaleBoardPost(row, today) {
  if (!BOARD_SOURCES.includes(row.source) || row.deadline || !row.posted_at) return false;
  return (new Date(today) - new Date(row.posted_at)) / 86400000 > BOARD_MAX_DAYS;
}
