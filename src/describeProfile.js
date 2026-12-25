import { categoryLabel } from "./constants";

// AI가 문장에서 알아들은 조건을 짧은 말로 풀어 보여준다. 잘못 알아들었을 때 바로 고쳐 말할 수 있게 하려는 것.
export function describeProfile(p) {
  if (!p) return [];
  return [
    p.region, p.grade && `${p.grade}학년`, p.enrollment, ...(p.majors || []).map((m) => `${m} 전공`),
    ...(p.categories || []).map(categoryLabel),
    p.bigOnly && "대기업·큰 기관만",
    p.minDaysLeft > 0 && `마감 ${p.minDaysLeft}일 이상 남은 것`,
    ...(p.includeKeywords || []).map((k) => `"${k}" 포함`),
    ...(p.excludeCategories || []).map((c) => `${categoryLabel(c)} 제외`),
    ...(p.excludeKeywords || []).map((k) => `"${k}" 제외`),
  ].filter(Boolean);
}
