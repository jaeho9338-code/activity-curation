// 수집 결과와 DB를 맞춘다(순수 함수). 예전엔 새 공고만 넣고 끝이라 마감 연장·분류 변경이 반영되지 않았고,
// 원문에서 내려간 공고도 계속 남았다(2026-12). 무엇을 넣고·고치고·지울지만 정하고, 실제 저장은 collect.js가 한다.
import { DedupIndex } from "./dedupe.js";
import { isResultAnnouncement, isJobPosting, isFinanceSales } from "./noiseFilter.js";
import { BOARD_SOURCES, isBoardNotice, isStaleBoardPost } from "./boards.js";

// 지역만 다르고 이름이 같은 정책·장학이 많은 소스. 제목만 보면 다른 도시 것을 중복으로 버린다(실측 306건).
const POLICY_SOURCES = ["온통청년", "한국장학재단"];
const isPolicy = (r) => POLICY_SOURCES.includes(r.source);

// 소스 간 중복 판별용 제목 정규화: 괄호 기호만 벗기고 안 내용은 남긴다(기호·공백 제거, 소문자화).
// 대괄호 안 내용을 통째로 지우면 "[부산] OO 공모전"과 "[서울] OO 공모전"이 하나로 뭉친다.
const norm = (t) => (t || "").replace(/[^0-9a-z가-힣]/gi, "").toLowerCase();
const sig = (r) => (isPolicy(r) ? `${norm(r.title)}|${norm(r.org)}` : norm(r.title));

const eligKey = (e) => JSON.stringify([!!e?.majorCorp, [...(e?.regions || [])].sort(), [...(e?.enrollment || [])].sort(), e?.text || ""]);

// 새로 받은 공고를 넣지 않을 이유. 없으면 null.
export function rejectReason(r, today) {
  if (r.closed || (r.deadline && r.deadline < today)) return "마감";
  const t = `${r.title} ${r.org || ""}`;
  if (["지자체", "대외활동", "봉사", "체험단"].includes(r.category) && (isResultAnnouncement(t) || isJobPosting(t))) return "노이즈";
  if (!["지자체", "혜택", "장학"].includes(r.category) && isFinanceSales(r.title, r.org)) return "노이즈";
  if (BOARD_SOURCES.includes(r.source) && (isBoardNotice(r.title) || isStaleBoardPost(r, today))) return "노이즈";
  return null;
}

// existing: DB 행, collected: 이번에 받은 행. 반환: { inserts, updates, removes:[{id, source, title, why}], stats }
export function planSync(existing, collected, today) {
  const byUrl = new Map(existing.map((r) => [r.url, r]));
  const seen = new Set(existing.map(sig));
  const near = new DedupIndex();
  for (const r of existing) if (!isPolicy(r)) near.add(r);

  const inserts = [], updates = [], removes = [], done = new Set();
  // 게시판에서 뒤로 밀려 이번에 못 본 글도 알림 글이면 내린다.
  const got = new Set(collected.map((r) => r.url));
  for (const r of existing) {
    if (BOARD_SOURCES.includes(r.source) && !got.has(r.url) && isBoardNotice(r.title)) removes.push({ id: r.id, source: r.source, title: r.title, why: "노이즈" });
  }
  const stats = { 중복: 0, 마감: 0, 노이즈: 0 };
  for (const { closed, ...r } of collected) {
    if (done.has(r.url)) continue;
    done.add(r.url);
    const old = byUrl.get(r.url);
    const why = rejectReason({ ...r, closed }, today);
    if (why) {
      stats[why]++;
      if (old) removes.push({ id: old.id, source: old.source, title: old.title, why });
      continue;
    }
    if (old) {
      // LLM이 본문을 읽어 채운 자격(parse-new.js)은 규칙 값으로 덮지 않는다.
      const eligibility = old.eligibility?.llmParsed || old.eligibility?.rawText ? old.eligibility : r.eligibility;
      const changed = old.title !== r.title || (old.deadline || null) !== (r.deadline || null) || old.category !== r.category
        || (r.posted_at && old.posted_at !== r.posted_at) || eligKey(old.eligibility) !== eligKey(eligibility);
      if (changed) updates.push({ url: r.url, title: r.title, org: r.org, category: r.category, deadline: r.deadline, posted_at: r.posted_at || old.posted_at, eligibility });
      continue;
    }
    const s = sig(r);
    if (seen.has(s) || (!isPolicy(r) && near.has(r))) { stats.중복++; continue; }
    seen.add(s);
    if (!isPolicy(r)) near.add(r);
    inserts.push({ ...r, posted_at: r.posted_at || today });
  }
  return { inserts, updates, removes, stats };
}

// 목록을 정말 끝까지 받았는지. 총 건수를 알고 그만큼 실제로 봤을 때만 참이다.
// slack은 받는 사이 바뀌는 몇 건을 봐주는 비율. 지우기 전에 하나씩 다시 확인하는 소스에만 준다.
export function isComplete(seenCount, totalCount, slack = 0) {
  return totalCount > 0 && seenCount >= totalCount * (1 - slack);
}

// 원문 목록에서 사라진 공고. listed는 이번에 목록에서 본 모든 주소. 한 번에 너무 많이 사라지면(절반 넘게)
// 소스 쪽 오류로 보고 아무것도 돌려주지 않는다.
export function findMissing(existing, source, listed) {
  const mine = existing.filter((r) => r.source === source);
  const gone = mine.filter((r) => !listed.has(r.url));
  return gone.length > Math.max(20, mine.length / 2) ? [] : gone;
}
