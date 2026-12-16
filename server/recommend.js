// 자연어 추천. 사용자가 자기소개+원하는 것을 자유롭게 쓰면, 프로필을 뽑아 규칙으로 지원 가능한 것만
// 추린 뒤(match.js), 의도에 맞게 LLM이 순위·이유를 달아 돌려준다. 규칙(자격 판정)과 LLM(말투 이해·추천)을
// 강점대로 나눠 쓴다. Gemini 무료 등급, 질문당 2콜(파싱+랭킹).
import { GoogleGenAI, Type } from "@google/genai";
import { fileURLToPath } from "url";
import { matchActivity } from "../src/match.js";
import { isPast } from "../src/deadline.js";
import { applyConstraints } from "./constraints.js";

// 클라이언트는 지연 생성한다. 모듈 로드 시점엔 아직 .env가 안 올라와 있을 수 있어서다.
let _client;
const getClient = () => (_client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }));
// 503(수요 폭주)·429가 잦아 모델 하나에 묶지 않는다. 앞 모델이 막히면 다음 모델로 넘긴다(전부 무료 등급).
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash"];

// 모델이 가끔 JSON을 중간에서 끊어 보낸다(실측 4회 중 1회). 통째로 실패시키지 말고 완성된 항목만 살린다.
export function parsePicks(text) {
  try { return JSON.parse(text).picks || []; } catch {
    return [...(text || "").matchAll(/\{\s*"index"\s*:\s*(\d+)\s*,\s*"reason"\s*:\s*"((?:[^"\\]|\\.)*)"\s*\}/g)]
      .map((m) => ({ index: Number(m[1]), reason: JSON.parse(`"${m[2]}"`) }));
  }
}

// 세 모델이 한꺼번에 막힐 때도 있어(실측), 한 바퀴 다 막히면 잠깐 쉬고 한 바퀴 더 돈다.
async function generate(params) {
  let last;
  for (let round = 0; round < 2; round++) {
    if (round) await new Promise((r) => setTimeout(r, 2000));
    for (const model of MODELS) {
      try { return await getClient().models.generateContent({ ...params, model }); }
      catch (e) {
        last = e;
        if (!/\b(503|429|UNAVAILABLE|RESOURCE_EXHAUSTED)\b/.test(e.message)) throw e;
      }
    }
  }
  throw new Error("AI 서버가 지금 붐벼요. 잠시 뒤 다시 시도해 주세요.", { cause: last });
}
const RANK_POOL = 600; // 랭킹에 넣을 후보 최대 수. 지원 가능 후보(실측 ~599건)를 거의 다 담아, 관련성 아닌
// 등록일로 좋은 활동이 잘리지 않게 한다. Gemini 컨텍스트가 넉넉해 이 정도 줄 수는 무료 등급에서도 감당된다.

// 1) 프롬프트 -> 프로필 + 의도. 지역·전공은 우리 canonical 값으로 강제한다.
// 없는 값은 필드를 생략하게 둔다(Gemini enum엔 빈 문자열을 못 넣는다). 그래서 지역·재학·카테고리는
// required에서 빼고, grade/income/gpa는 숫자라 없으면 0으로 받는다.
const PROFILE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    region: { type: Type.STRING, enum: ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "강원", "충청", "전라", "경상", "제주"] },
    grade: { type: Type.INTEGER },        // 1~4, 없으면 0
    enrollment: { type: Type.STRING, enum: ["재학", "휴학", "졸업예정"] },
    majors: { type: Type.ARRAY, items: { type: Type.STRING, enum: ["인문", "경영", "경제", "교육", "과학", "IT", "의학", "예술"] } },
    category: { type: Type.STRING, enum: ["대외활동", "공모전", "장학", "지자체", "봉사", "동아리"] },
    income: { type: Type.INTEGER },       // 소득분위 1~10, 없으면 0
    gpa: { type: Type.NUMBER },           // 학점, 없으면 0
    intent: { type: Type.STRING },        // 무엇을 원하는지 한두 문장 요약(경쟁률·스펙·전공무관 등 뉘앙스 포함)
    // 제약 조건. 규칙(constraints.js)으로 확실하게 거른다.
    excludeCategories: { type: Type.ARRAY, items: { type: Type.STRING, enum: ["대외활동", "공모전", "장학", "지자체", "봉사", "동아리"] } },
    excludeKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    includeKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    minDaysLeft: { type: Type.INTEGER },  // 마감까지 최소 며칠, 없으면 0
    bigOnly: { type: Type.BOOLEAN },      // 대기업·유명 기관만
  },
  required: ["grade", "majors", "income", "gpa", "intent"],
};

async function parsePrompt(prompt) {
  const res = await generate({
    contents: `사용자가 자기소개와 찾고 싶은 것을 자유롭게 적었다. 프로필과 의도를 뽑아라.
- region: 사는 지역을 위 enum 중 하나로(부산대·부산 거주 -> 부산). 물리학과 같은 전공은 majors로(과학).
- majors: 사용자가 "내 전공"을 직접 말했을 때만 넣는다. 찾는 분야(마케팅 활동 등)나 추측으로 채우지 않는다. 안 말했으면 빈 배열.
- grade: 학년 정수(3학년 -> 3), 없으면 0. income/gpa도 없으면 0.
- category: 대외활동/공모전/장학/지자체 중 원하는 것, 안 정해졌으면 "".
- intent: "경쟁률 높은", "스펙에 도움", "전공 무관 좋은 경험" 같은 뉘앙스를 다 담아 한두 문장으로.
- 제약 조건은 빠짐없이 따로 뽑는다. 욕설·짜증 같은 감정 표현은 무시하고 요구 내용만 본다.
  - excludeCategories: "동아리 빼고", "봉사 말고"처럼 빼라는 카테고리.
  - excludeKeywords: "서포터즈 말고", "체험단 빼고"처럼 제목에 들어가면 안 되는 단어(짧은 핵심어로).
  - includeKeywords: "마케팅 관련만", "AI 쪽으로만"처럼 활동 '주제'로 반드시 들어가야 하는 단어. '만'·'only'가 없으면 비워 둔다.
    "대기업만"·"기업 활동만"·"유명한 곳만"은 주제가 아니라 주최 규모라 여기 넣지 말고 bigOnly로만 표시한다.
  - minDaysLeft: "마감 2주 이상 남은" -> 14, "한 달 이상" -> 30. 없으면 0.
  - bigOnly: "대기업만", "유명한 곳만", "큰 회사만", "기업 활동만"이면 true.
  예) "부산 3학년 서포터즈 말고 마감 2주 이상 남은 기업 활동" -> region 부산, grade 3, excludeKeywords ["서포터즈"], minDaysLeft 14, bigOnly true
  예) "동아리 빼고 금융스쿨 빼고 대기업 대외활동만" -> category 대외활동, excludeCategories ["동아리"], excludeKeywords ["금융스쿨"], includeKeywords [], bigOnly true
사용자 글: """${prompt}"""`,
    config: { responseMimeType: "application/json", responseSchema: PROFILE_SCHEMA, maxOutputTokens: 4000 },
  });
  const p = JSON.parse(res.text);
  return {
    region: p.region || null,
    grade: p.grade || null,
    enrollment: p.enrollment || null,
    majors: p.majors || [],
    category: p.category || null,
    income: p.income || null,
    gpa: p.gpa || null,
    intent: p.intent || prompt,
    excludeCategories: p.excludeCategories || [],
    excludeKeywords: p.excludeKeywords || [],
    includeKeywords: p.includeKeywords || [],
    minDaysLeft: p.minDaysLeft || 0,
    bigOnly: !!p.bigOnly,
  };
}

// 2) DB에서 후보를 읽어 규칙으로 지원 가능(eligible/near)한 것만 추린다.
async function eligibleCandidates(supabase, profile) {
  let all = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("postings").select("id,title,org,category,source,url,deadline,posted_at,parse_status,eligibility").range(from, from + 999);
    if (profile.category) q = q.eq("category", profile.category);
    const { data, error } = await q;
    if (error) throw error;
    all = all.concat(data);
    if (data.length < 1000) break;
  }
  // match.js 프로필 모양. 전공은 사용자 전공을 넣어 무관·해당전공 공고를 통과시킨다(타 전공제한만 제외).
  const mp = { grade: profile.grade, major: profile.majors[0] || null, region: profile.region, enrollment: profile.enrollment, income: profile.income, gpa: profile.gpa };
  return applyConstraints(all, profile).filter((a) => {
    if (isPast(a.deadline)) return false;
    const r = matchActivity({ ...a, parseStatus: a.parse_status }, mp);
    return r.status === "eligible" || r.status === "near";
  });
}

// 3) 의도에 맞게 LLM이 top N 순위+이유. 후보는 제목·기관·카테고리만 압축해서 넣는다.
const RANK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    picks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { index: { type: Type.INTEGER }, reason: { type: Type.STRING } },
        required: ["index", "reason"],
      },
    },
  },
  required: ["picks"],
};

async function rankByIntent(intent, candidates, topN = 15) {
  // 상한을 넘으면 최신 등록순(posted_at 내림차순)으로 잘라, 오래된 게 먼저 밀려나고 최신 공고가 랭킹에 들어가게 한다.
  const pool = [...candidates]
    .sort((a, b) => (b.posted_at || "").localeCompare(a.posted_at || ""))
    .slice(0, RANK_POOL);
  const list = pool.map((c, i) => `${i}. ${c.title} | ${c.org || ""} | ${c.category} | 마감 ${c.deadline || "상시"}`).join("\n");
  const res = await generate({
    contents: `사용자가 원하는 것: "${intent}"

아래는 사용자가 '지원 가능한' 활동 목록이다(번호. 제목 | 기관 | 카테고리 | 마감). 의도에 정말로 맞는 것만
골라 '가장 잘 맞는 순서대로' 최대 ${topN}개를 반환한다.
의도에 '실제로 담긴' 기준으로만 판단한다. 아래는 자주 나오는 기준이며, 의도에 없는 기준을 임의로 들이대지 않는다:
- 의도가 "경쟁률 높은/유명한/스펙에 도움"이면 → 주최가 대기업·정부부처·공공기관·지자체·대학·유명 재단처럼 규모·공신력이 큰 곳을 우선(개인·소규모·무명은 뒤로).
- 의도가 "좋은 경험/시야 확장/새로운 도전/다양함"이면 → 규모보다 활동 성격이 새롭고 시야를 넓혀줄 만한 것(해외·문화교류·탐방·기획·리더십·현장체험 등)을 우선한다. 규모 큰 서포터즈만 나열하지 않는다.
- 시기 언급(방학·여름·단기)이 있으면 마감이 그 시기와 맞는 것을 우선한다.
- 전공·분야 언급이 있으면 그 분야 활동을 우선한다.
- 의도에 '잘 맞는' 것은 최대 ${topN}개까지 충분히 담아라(맞는 게 많으면 ${topN}개를 다 채운다). 단, 의도에 '정말 안 맞는' 것을 수를 채우려고 억지로 끼워넣지는 마라.
없는 걸 지어내지 말고 목록 번호 안에서만 고른다. 이유는 '왜 이 의도에 맞는지'를 구체적 근거로 한 줄.
목록:
${list}`,
    config: { responseMimeType: "application/json", responseSchema: RANK_SCHEMA, maxOutputTokens: 8000 },
  });
  const picks = parsePicks(res.text);
  return picks.map((p) => ({ ...pool[p.index], reason: p.reason })).filter((x) => x.id != null);
}

// 전체: 프롬프트 -> 프로필 -> 규칙필터 -> 랭킹. 반환: { profile, total, results:[{...posting, reason}] }
export async function recommend(prompt, supabase, topN = 15) {
  const profile = await parsePrompt(prompt);
  const candidates = await eligibleCandidates(supabase, profile);
  const results = candidates.length ? await rankByIntent(profile.intent, candidates, topN) : [];
  return { profile, candidateCount: candidates.length, results };
}

// 직접 실행: 프롬프트를 넣어 추천이 유의미하게 나오는지 확인.
//   node recommend.js "나는 부산에 사는 3학년 물리학과 학생이야. 스펙에 도움될 대외활동 찾아줘"
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await import("dotenv/config");
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
  const prompt = process.argv.slice(2).join(" ") || "부산 사는 3학년, 스펙에 도움될 대외활동";
  const { profile, candidateCount, results } = await recommend(prompt, supabase);
  console.log("프로필:", JSON.stringify(profile, null, 0));
  console.log(`지원 가능 후보 ${candidateCount}건 -> 추천 ${results.length}건`);
  for (const r of results) console.log(`  · ${r.title.slice(0, 45)} | ${r.org || ""}\n    -> ${r.reason}`);
}
