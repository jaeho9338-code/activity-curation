// 온통청년 청년정책 수집기. 크롤링이 아니라 API 호출이라 구조화 JSON을 받는다. (docs/데이터-수집.md)
// 지역이 이미 구조 필드로 와서 규칙 매핑만으로 충분하다(LLM 불필요). 전공·학년은 청년정책 특성상
// 대부분 무관(대학생 전용 프로그램이 아니라 청년 전반 대상)이라 빈 배열로 둔다. 나이는 매칭에서 안 써서 안 뽑는다.
import { load } from "cheerio";
import { fileURLToPath } from "url";

const BASE = "https://www.youthcenter.go.kr";
const DETAIL_BASE = `${BASE}/youthPolicy/ythPlcyTotalSearch/ythPlcyDetail`;
const KEY = process.env.YOUTH_POLICY_API_KEY;

// 행정표준코드(시군구코드) 앞 2자리 -> 지역명. zipCd 필드가 실제로는 우편번호가 아니라 이 코드다(실측 확인).
// 값은 canonical REGIONS(13개)로 통일한다. 유저가 고르는 지역명과 같아야 매칭이 된다.
// 충남/충북/세종 -> 충청, 전남/전북 -> 전라, 경남/경북 -> 경상 (regionLookup의 PROVINCE 매핑과 동일).
// 2026년 개편 코드: 12 전남광주통합특별시(광주·전라 둘 다), 51 강원, 52 전북. 이걸 몰라 900여 건이 전국으로 떴었다.
const REGION_PREFIX = {
  12: ["광주", "전라"], 51: "강원", 52: "전라",
  11: "서울", 26: "부산", 27: "대구", 28: "인천", 29: "광주", 30: "대전", 31: "울산", 36: "충청",
  41: "경기", 42: "강원", 43: "충청", 44: "충청", 45: "전라", 46: "전라", 47: "경상", 48: "경상", 50: "제주",
};
// 부산 기초구군 코드(zipCd 앞 5자리). 금정구만 따로 골라 쓸 때 참고.
export const BUSAN_GEUMJEONG_CODE = "26410";

// zipCd(콤마 목록) -> canonical 지역명 배열. 서로 다른 시도가 8개 이상 걸리면 사실상 전국 대상 -> 무관([]).
export function deriveRegions(zipCd) {
  const codes = (zipCd || "").split(",").map((s) => s.trim()).filter(Boolean);
  const names = new Set();
  for (const c of codes) {
    const region = REGION_PREFIX[c.slice(0, 2)];
    if (region) for (const r of [region].flat()) names.add(r);
  }
  if (names.size >= 8) return [];
  return [...names];
}

// ptcpPrpTrgtCn(참여제외대상)에 "재학생"이 있으면(이 필드 자체가 제외 목록이라 언급=제외란 뜻) 재학생은
// 못 들어간다. 재학상태는 {재학, 휴학, 졸업예정} 셋인데, 재학만 빠지면 남는 허용집합은 {휴학, 졸업예정}이다.
// 졸업예정만 주면 휴학생이 모든 "재학생 제외" 공고에서 잘못 걸러진다(false negative, 안 놓치기 원칙 위반).
// 재학생 언급 자체가 없으면 무관([]).
export function deriveEnrollment(ptcpPrpTrgtCn) {
  const text = ptcpPrpTrgtCn || "";
  if (!text.includes("재학생")) return [];
  return ["휴학", "졸업예정"];
}

// "20260101 ~ 20261231" -> 끝 날짜를 YYYY-MM-DD로. 여러 회차면 가장 늦은 날. 비어있으면 null.
export function parseDeadline(aplyYmd) {
  const s = ((aplyYmd || "").match(/\d{8}/g) || []).sort().at(-1);
  if (!s) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

// 신청기간 구분: 0057001 특정기간, 0057002 상시, 0057003 마감. 마감인데 날짜가 비어 있어 966건이 '상시'로 떴었다.
// 사업 기간이 끝난 것과 제목에 접수 마감이라고 적힌 것도 끝난 것으로 본다.
export function isClosed(p, today) {
  if (p.aplyPrdSeCd === "0057003") return true;
  const end = (p.bizPrdEndYmd || "").trim();
  if (/^\d{8}$/.test(end) && end < today.replace(/-/g, "")) return true;
  return /[([](접수\s*)?(마감|종료)[)\]]|접수\s*마감[)\]]|모집_?마감/.test(p.plcyNm || "");
}

async function callApi(pageNum, pageSize) {
  const url = `${BASE}/go/ythip/getPlcy?apiKeyNm=${KEY}&pageNum=${pageNum}&pageSize=${pageSize}&rtnType=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`온통청년 ${res.status}`);
  const json = await res.json();
  if (json.resultCode !== 200) throw new Error(`온통청년 API 오류: ${json.resultMessage}`);
  // 모양이 다르면 빈 목록이 아니라 실패다. 빈 목록으로 넘기면 멀쩡한 공고가 '내려간 것'처럼 보인다.
  if (!Array.isArray(json.result?.youthPolicyList) || !(json.result?.pagging?.totCount > 0)) throw new Error("온통청년 응답 모양이 다름");
  return json.result;
}

// 한 페이지. 반환: { totalCount, items:[{ plcyNo, title, org, deadline, regions, text, sourceUrl }] }
export async function fetchList(pageNum = 1, pageSize = 100, today = new Date().toISOString().slice(0, 10)) {
  const result = await callApi(pageNum, pageSize);
  const items = (result.youthPolicyList || []).map((p) => {
    return {
      plcyNo: p.plcyNo,
      title: load(`<p>${(p.plcyNm || "").replace(/<(?=[^a-z/])/gi, "&lt;")}</p>`)("p").text().trim(), // &lt; 같은 표기를 글자로
      closed: isClosed(p, today),
      postedAt: /^\d{4}-\d{2}-\d{2}/.test(p.frstRegDt || "") ? p.frstRegDt.slice(0, 10) : null,
      org: p.sprvsnInstCdNm || "",
      deadline: parseDeadline(p.aplyYmd),
      regions: deriveRegions(p.zipCd),
      text: (p.plcySprtCn || p.plcyExplnCn || "").replace(/\s+/g, " ").trim(),
      mclsfNm: p.mclsfNm || "", // 중분류(실측: "교육비지원" 등). 장학 성격 판별에 씀 - collect.js
      enrollment: deriveEnrollment(p.ptcpPrpTrgtCn),
      sourceUrl: `${DETAIL_BASE}/${p.plcyNo}`,
    };
  });
  return { totalCount: result.pagging?.totCount ?? 0, items };
}

export function toRaw(item) {
  return {
    source_url: item.sourceUrl,
    raw_title: item.title,
    org: item.org,
    deadline: item.deadline,
    raw_text: item.text,
    scraped_at: new Date().toISOString(),
  };
}

// 직접 실행: 목록 몇 건 + 부산/금정구 필터 결과를 찍어 실제로 되는지 확인.
//   node sources/youthcenter.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { totalCount, items } = await fetchList(1, 20);
  console.log(`온통청년 청년정책 총 ${totalCount}건 (이번 페이지 ${items.length}건)\n`);
  for (const it of items.slice(0, 8)) {
    console.log(`- ${it.title.slice(0, 35)} | 지역:${it.regions.join(",") || "전국"} | 마감:${it.deadline ?? "상시"}`);
  }
  const busan = items.filter((it) => it.regions.includes("부산"));
  console.log(`\n부산 포함 정책: ${busan.length}건`);
}
