// 자연어 추천의 '하지 마라/꼭 해라' 조건을 규칙으로 거른다. LLM 랭커에 문장으로만 넘기면
// "동아리 빼라"를 무시하고 섞어 내서(2026-12 실측), 걸러내는 건 여기서 확실하게 한다.
import { daysLeft } from "../src/deadline.js";

// c: { excludeCategories[], excludeKeywords[], includeKeywords[], minDaysLeft, bigOnly, category }
export function applyConstraints(items, c) {
  const exCat = new Set(c.excludeCategories || []);
  // 동아리는 노이즈가 많아, 동아리를 직접 찾는 게 아니면 늘 뺀다.
  if (c.category !== "동아리") exCat.add("동아리");
  const ex = (c.excludeKeywords || []).map((k) => k.toLowerCase()).filter(Boolean);
  // 규모 표현(대기업·기업·유명)은 제목 단어가 아니라 bigOnly로 거른다. AI가 여기에 넣어 0건이 되던 걸 막는다(2026-12).
  const SCALE = /^(대기업|중견기업|기업|대기업급|유명|유명한|큰\s*회사|공기업)$/;
  const inc = (c.includeKeywords || []).map((k) => k.toLowerCase().trim()).filter((k) => k && !SCALE.test(k));
  return items.filter((a) => {
    if (exCat.has(a.category)) return false;
    const text = `${a.title || ""} ${a.org || ""}`.toLowerCase();
    if (ex.some((k) => text.includes(k))) return false;
    if (inc.length && !inc.some((k) => text.includes(k))) return false;
    // 마감 조건: 상시(마감 없음)는 남은 날이 무한이라 통과시킨다.
    if (c.minDaysLeft > 0 && a.deadline && daysLeft(a.deadline) < c.minDaysLeft) return false;
    if (c.bigOnly && !a.eligibility?.majorCorp) return false;
    return true;
  });
}
