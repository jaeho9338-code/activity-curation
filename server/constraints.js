// 자연어 추천의 '하지 마라/꼭 해라' 조건을 규칙으로 거른다. LLM 랭커에 문장으로만 넘기면
// "동아리 빼라"를 무시하고 섞어 내서(2026-12 실측), 걸러내는 건 여기서 확실하게 한다.
import { daysLeft } from "../src/deadline.js";

// 화면에서도 기본으로 꺼 두는 카테고리. 직접 찾을 때만 넣는다.
const HIDDEN = ["혜택", "체험단"];

// c: { categories[], excludeCategories[], excludeKeywords[], includeKeywords[], minDaysLeft, bigOnly }
export function applyConstraints(items, c) {
  const exCat = new Set(c.excludeCategories || []);
  const want = new Set(c.categories || []);
  for (const h of HIDDEN) if (!want.has(h)) exCat.add(h);
  const ex = (c.excludeKeywords || []).map((k) => k.toLowerCase()).filter(Boolean);
  // 규모 표현(대기업·기업·유명)은 제목 단어가 아니라 bigOnly로 거른다. AI가 여기에 넣어 0건이 되던 걸 막는다(2026-12).
  const SCALE = /^(대기업|중견기업|기업|대기업급|유명|유명한|큰\s*회사|공기업)$/;
  const inc = (c.includeKeywords || []).map((k) => k.toLowerCase().trim()).filter((k) => k && !SCALE.test(k));
  return items.filter((a) => {
    if (exCat.has(a.category) || (want.size && !want.has(a.category))) return false;
    const text = `${a.title || ""} ${a.org || ""}`.toLowerCase();
    if (ex.some((k) => text.includes(k))) return false;
    if (inc.length && !inc.some((k) => text.includes(k))) return false;
    // 마감 조건: 상시(마감 없음)는 남은 날이 무한이라 통과시킨다.
    if (c.minDaysLeft > 0 && a.deadline && daysLeft(a.deadline) < c.minDaysLeft) return false;
    if (c.bigOnly && !a.eligibility?.majorCorp) return false;
    return true;
  });
}

// 필수 단어는 제목에 그 말이 그대로 있어야 해서 "해외 탐방"처럼 풀어 쓴 말이면 0건이 되기 쉽다(2026-12 실측).
// 너무 적게 남으면 필수 단어를 풀고, 순위 매길 때 우선하도록 넘긴다.
const MIN_WITH_KEYWORDS = 5;
export function applyWithFallback(items, c) {
  const strict = applyConstraints(items, c);
  if (!c.includeKeywords?.length || strict.length >= MIN_WITH_KEYWORDS) return { items: strict, relaxed: [] };
  return { items: applyConstraints(items, { ...c, includeKeywords: [] }), relaxed: c.includeKeywords };
}
