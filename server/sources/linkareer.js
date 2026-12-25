// 링커리어 수집기(대외활동 핵심). 내부 GraphQL API 를 직접 부른다(키 불필요, POST). (docs/데이터-수집.md)
// activityTypeID 로 유형을 거른다: 1=대외활동, 2=동아리/서포터즈, 3=공모전. 채용(5)은 우리 대상이 아니라 제외.
// 목록에서 id·제목·기관·마감(recruitCloseAt)을 받고, 상세 자격 자유문장은 이후 LLM 으로.
import { fileURLToPath } from "url";

const API = "https://api.linkareer.com/graphql";
const UA = "Mozilla/5.0 (compatible; ActivityCurationBot/0.1; personal project, links to source)";

// 우리가 쓰는 유형(채용 제외). 화면 카테고리로 매핑도 같이 둔다.
export const TYPES = [
  { id: 1, category: "대외활동" },
  { id: 2, category: "대외활동" }, // 동아리/서포터즈도 대외활동으로
  { id: 3, category: "공모전" },
];

async function gql(query) {
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json();
  if (json.errors) throw new Error("링커리어 GraphQL: " + json.errors[0].message);
  return json.data;
}

// targets 이름 조합으로 대학생 대상 여부 판별. '청소년'만 있으면 대학생 대상 아님(제외 대상).
// '대상 제한 없음'·'대학생'·'직장인/일반인' 중 하나라도 있으면 대학생도 지원 가능.
function isForUniv(targets) {
  const names = (targets || []).map((t) => t.name);
  return names.some((n) => n === "대상 제한 없음" || n === "대학생" || n === "직장인/일반인");
}

// 노이즈(친목·스포츠레저 캐주얼 동아리) 판별용 카테고리. 이력에 별 도움 안 되는 소모임 성격.
const NOISE_CATEGORIES = ["친목", "스포츠/레저"];
function isNoise(categories) {
  const names = (categories || []).map((c) => c.name);
  return names.some((n) => NOISE_CATEGORIES.includes(n));
}

// 한 유형의 한 페이지. 반환: { totalCount, items:[{ id, title, org, deadline, forUniv, isNoise, sourceUrl }] }
export async function fetchList(activityTypeID, page = 1, pageSize = 20) {
  // 기본 정렬(추천순)은 부를 때마다 순서가 달라 페이지 사이로 매번 5%쯤 빠졌다(2062건 중 1971·1935건, 2026-12). 등록순으로 고정한다.
  const q = `{ activities(filterBy:{activityTypeID:${activityTypeID}}, orderBy:{field:CREATED_AT,direction:DESC}, pagination:{page:${page},pageSize:${pageSize}}) { totalCount nodes { id title createdAt recruitCloseAt organizationName organizationType targets { name } categories { name } } } }`;
  const { activities } = await gql(q);
  const items = activities.nodes.map((n) => ({
    id: n.id,
    title: (n.title || "").replace(/\s+/g, " ").trim(),
    org: n.organizationName || "",
    // 올린 쪽이 직접 고른 기관 유형(동아리/학생자치단체·대기업·중견기업·공공기관/공기업 등).
    orgType: n.organizationType || "",
    deadline: n.recruitCloseAt ? new Date(Number(n.recruitCloseAt)).toISOString().slice(0, 10) : null,
    postedAt: n.createdAt ? new Date(Number(n.createdAt)).toISOString().slice(0, 10) : null,
    forUniv: isForUniv(n.targets),
    isNoise: isNoise(n.categories),
    sourceUrl: `https://linkareer.com/activity/${n.id}`,
  }));
  return { totalCount: activities.totalCount, items };
}

// 목록에서 사라진 글이 정말 끝났는지 공고 하나를 직접 물어본다. 지워졌거나(PERMANENTLY_MOVE) 담당자가 숨겼거나
// (TEMPORARY_MOVE) 일찍 마감했을 때만 true. 그 밖의 오류·애매한 응답은 false = 남겨 둔다.
export function isGone(json, now = Date.now()) {
  const code = json?.errors?.[0]?.extensions?.code;
  if (code) return code === "PERMANENTLY_MOVE" || code === "TEMPORARY_MOVE";
  const close = Number(json?.data?.activity?.recruitCloseAt);
  return close > 0 && close < now;
}
export async function isRemoved(url) {
  const id = url.match(/\/activity\/(\d+)$/)?.[1];
  if (!id) return false;
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify({ query: `{ activity(id:"${id}") { id recruitCloseAt } }` }),
    signal: AbortSignal.timeout(20000),
  });
  return isGone(await res.json());
}

export function toRaw(item, category) {
  return {
    source_url: item.sourceUrl,
    raw_title: item.title,
    org: item.org,
    category,
    deadline: item.deadline,
    raw_text: item.title,
    scraped_at: new Date().toISOString(),
  };
}

// 직접 실행: 유형별로 총 건수 + 샘플을 찍어 링커리어 수집이 되는지 확인.
//   node sources/linkareer.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const t of TYPES) {
    const { totalCount, items } = await fetchList(t.id, 1, 3);
    console.log(`\n[${t.category}] activityTypeID=${t.id} 총 ${totalCount}건`);
    for (const it of items) console.log(`  - ${it.title.slice(0, 40)} | ${it.org} | 마감 ${it.deadline}`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
