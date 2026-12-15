// 2026-12 정리: 동아리는 아예 없애고, 금융 영업 스쿨류를 지우고, 대기업 표시를 링커리어 기관 유형으로 다시 단다.
//   node scripts/cleanup-2026-12.js            (dry-run)
//   node scripts/cleanup-2026-12.js --apply
import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import * as linkareer from "../sources/linkareer.js";
import { isFinanceSales } from "../noiseFilter.js";
import { classifyActivity } from "../classify.js";
import { isMajorCorp } from "../majorCorp.js";

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const apply = process.argv.includes("--apply");

// 링커리어 url -> { 유형 id, 기관 유형 }
const lk = new Map();
for (const t of linkareer.TYPES) {
  for (let p = 1; p <= 30; p++) {
    const { items, totalCount } = await linkareer.fetchList(t.id, p, 100);
    for (const it of items) lk.set(it.sourceUrl, { typeId: t.id, orgType: it.orgType });
    if (p * 100 >= totalCount) break;
  }
}

const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await supabase.from("postings").select("id,title,org,url,category,source,eligibility").range(from, from + 999);
  if (error) throw error;
  rows.push(...data);
  if (data.length < 1000) break;
}

const drop = [], why = {}, flagUpdates = [];
const mark = (r, reason) => { drop.push(r.id); why[reason] = (why[reason] || 0) + 1; if (process.argv.includes("--show") && reason !== "동아리 카테고리") console.log(reason, "|", r.title.slice(0, 50), "|", (r.org || "").slice(0, 20)); };
for (const r of rows) {
  const info = lk.get(r.url);
  if (r.category === "동아리") { mark(r, "동아리 카테고리"); continue; }
  if (info?.orgType === "동아리/학생자치단체" && r.category !== "공모전") { mark(r, "링커리어 동아리 기관"); continue; }
  if (r.category !== "지자체" && r.category !== "장학" && isFinanceSales(r.title, r.org)) { mark(r, "금융 영업 스쿨"); continue; }
  if (r.source === "링커리어" && r.category === "대외활동" && classifyActivity(r.title, r.org, info?.typeId ?? null) === "동아리") { mark(r, "제목상 동아리"); continue; }
  if (r.source === "링커리어") {
    const flag = isMajorCorp(r.org, info?.orgType || "");
    if (!!r.eligibility?.majorCorp !== flag) flagUpdates.push({ id: r.id, eligibility: { ...r.eligibility, majorCorp: flag } });
  }
}
console.log(`전체 ${rows.length}건 중 삭제 ${drop.length}건`, JSON.stringify(why));
if (process.argv.includes("--show")) for (const u of flagUpdates) { const r = rows.find((x) => x.id === u.id); console.log("대기업+", "|", r.title.slice(0, 45), "|", (r.org || "").slice(0, 20), "|", lk.get(r.url)?.orgType); }
console.log(`대기업 표시 변경 ${flagUpdates.length}건 (켜짐 ${flagUpdates.filter((u) => u.eligibility.majorCorp).length})`);

if (apply) {
  for (let i = 0; i < drop.length; i += 200) {
    const { error } = await supabase.from("postings").delete().in("id", drop.slice(i, i + 200));
    if (error) throw error;
  }
  for (const u of flagUpdates) {
    const { error } = await supabase.from("postings").update({ eligibility: u.eligibility }).eq("id", u.id);
    if (error) throw error;
  }
  console.log("적용 완료");
} else console.log("dry-run입니다. --apply 로 적용");
