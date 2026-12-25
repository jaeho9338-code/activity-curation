// 한 기관이 여러 개 올린 공고를 카드 하나로 접는다(한국학생리서치센터 16건, BDAI 9건이 목록을 채웠다, 2026-12).
// 맨 앞 공고만 보이고 나머지는 그 카드 아래에 접힌다. 순서는 그대로다.
const MIN = 3;
// 시·도 이름으로 수십 건씩 올라오는 지자체·혜택·장학은 도배가 아니라서 묶지 않는다.
const SKIP = new Set(["지자체", "혜택", "장학"]);

const orgKey = (org) => (org || "").replace(/주식회사|사단법인|재단법인|\(주\)|\(사\)|\(재\)|\s/g, "").toLowerCase();

export function groupByOrg(items) {
  const count = new Map();
  const keyOf = (a) => (SKIP.has(a.category) ? "" : orgKey(a.org));
  for (const a of items) { const k = keyOf(a); if (k) count.set(k, (count.get(k) || 0) + 1); }
  const groups = [], byKey = new Map();
  for (const a of items) {
    const k = keyOf(a);
    if (!k || count.get(k) < MIN) { groups.push({ lead: a, rest: [] }); continue; }
    if (byKey.has(k)) { byKey.get(k).rest.push(a); continue; }
    const g = { lead: a, rest: [] };
    byKey.set(k, g);
    groups.push(g);
  }
  return groups;
}
