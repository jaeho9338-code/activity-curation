// 자동 수집기 (다중 소스 총망라 + 중복 제거). 여러 곳을 페이지 끝까지 크롤 -> 정규화로 중복 합치기 -> Supabase upsert.
// 지역·조건 안 가리고 전국/제한없음 전부 모은다(총망라). 부산·국립대·과학 우선은 "정렬/필터"에서 처리, 수집에서 안 버린다.
// service key 로 쓰므로 손 붙여넣기 불필요. url 유일키(같은 소스 중복) + 제목 정규화(소스 간 중복) 두 겹으로 막는다.
//   node batch/collect.js
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import * as contestkorea from "../sources/contestkorea.js";
import * as wevity from "../sources/wevity.js";
import * as busan from "../sources/busan_youth.js";
import * as seoul from "../sources/seoul_youth.js";
import * as gyeongbuk from "../sources/gyeongbuk_youth.js";
import * as daegu from "../sources/daegu_youth.js";
import * as pohang from "../sources/pohang_youth.js";
import * as linkareer from "../sources/linkareer.js";
import * as youthcenter from "../sources/youthcenter.js";
import * as scholarship from "../sources/scholarship.js";
import { deriveRegionFromDistrict } from "../regionLookup.js";
import { isClubNoise, isFinanceSales } from "../noiseFilter.js";
import { isMajorCorp } from "../majorCorp.js";
import { classifyActivity, isBrandPromo } from "../classify.js";
import { policyCategory, boardCategory } from "../policy.js";
import { titleDeadline } from "../boards.js";
import { planSync, findMissing, isComplete } from "../sync.js";
import { purgeExpired } from "../scripts/purge-expired.js";

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 놓침 방지 자동화(총망라): 페이지 수를 손으로 안 정하고, "마감 지난 게 연속 N건 나오면 그 소스는 그만 긁는다"로
// 실제 규모에 자동으로 맞춘다. 이 로직 자체가 실패해도 안 멈추는 사고를 막기 위해, 절대 상한(HARD_MAX_PAGES)을
// 독립적으로 같이 둔다(비용 안전장치와 같은 이중 방어 원칙 - 하나만 믿지 않는다).
const CONSECUTIVE_EXPIRED_STOP = 30;
// 실측 확인(콘코 10페이지): 마감 지난 게 뭉쳐서 안 나오고 흩어져 있어, 연속감지가 실제로는 잘 안 걸릴 수 있다.
// 그래서 절대 상한(HARD_MAX_PAGES)이 사실상의 진짜 제동장치다. 15페이지(약 1,500건/소스)는 이미 실측 검증된
// 범위(863/1,026건 살아있음 확인)라 실행 시간도 감당 가능한 선에서 잡았다.
const HARD_MAX_PAGES = 15;
// 온통청년은 상세페이지 요청 없이 한 콜에 100건씩 오는 가벼운 API라 위 상한(느린 소스 기준)을 그대로
// 적용하면 안 된다. 40페이지로 뒀더니 4159건(2026-12)에서 잘려, 100페이지까지 열고 진짜 종료는 totalCount로 한다.
const YOUTHCENTER_MAX_PAGES = 100;
// 링커리어도 온통청년처럼 목록 한 방에 다 오는 가벼운 API(건당 상세요청 없음)라, 콘코용 15페이지 상한을
// 적용하면 안 된다. 실측 유형별 총건수(614/801/1081)를
// 다 담게 넉넉히 30페이지(pageSize 100 = 3000건)까지 열고, 진짜 종료는 totalCount 도달로 한다.
const LINKAREER_MAX_PAGES = 30;
const LINKAREER_PAGE_SIZE = 100;
const base = { grades: [], majors: [], regions: [], enrollment: [], incomeMax: null, gpaMin: null };

// 마감일 문자열(YYYY-MM-DD)이 오늘보다 이전이면 지난 것. null(상시)은 안 지난 것으로 본다.
function isExpired(deadline) {
  return !!deadline && deadline < today;
}

// 주최기관명에 지자체 신호가 있으면 true. 완벽한 판별은 불가능하다(예: 기초자치단체명 전부는 못 커버).
// 애매하면 확인 필요로 두는 게 원칙이라, 놓치는 쪽(false negative)보다 과탐(false positive)이 안전하다.
const REGION_NAMES = ["서울", "부산", "대구", "인천", "광주", "대전", "울산", "세종", "경기", "강원", "충북", "충남", "전북", "전남", "경북", "경남", "제주", "충청", "전라", "경상"];
function isLocalGovOrg(org) {
  if (!org) return false;
  const hasRegion = REGION_NAMES.some((r) => org.includes(r));
  const hasAdminWord = /구청|시청|군청|도청|자치구|광역시|특별시|복지관|사회복지협의회|문화재단|청년센터|청소년재단|평생학습관/.test(org);
  const nationalSignal = /전국|정부|중앙|문화체육관광부|교육부|대한민국|국립/.test(org);
  return (hasRegion || hasAdminWord) && !nationalSignal;
}

// 콘코: 참가대상 -> 대학생 대상 여부(규칙). 나머지 자유문장은 이후 LLM.
function contestEligibility(target, body) {
  const t = (target || "").replace(/\s+/g, "");
  const forUniv = /누구나|일반인|대학생|대학원생|청년/.test(t);
  // 지역은 '참가대상(target)'에서만 뽑는다. 본문(body)에는 주최지·소재·후원사가 나와서("김유정신인문학상"의
  // 춘천, "서울현충원 공모전"의 서울) 개최지를 참가제한으로 오인해 전국 오픈 공고를 잘못 제외하게 된다.
  // 참가대상은 "부산 거주 대학생"처럼 진짜 제한이 적히는 자리라 여기만 본다. 못 맞추면 무관(모두에게 노출).
  const regions = deriveRegionFromDistrict(target || "");
  return { ...base, regions, forUniv, text: (target || "").replace(/\s+/g, " ").trim() };
}

// 콘코는 장학금도 공모전 섹션에 섞여 온다(대표분야가 '문학·문예' 등으로 와서 분야로는 못 가른다).
// 제목에 '장학생 선발/모집'·'장학금 신청/지원'이 있으면 장학으로. '롯데장학재단 사진공모전'처럼 후원사만
// 장학재단인 공모전은 안 걸리게 '장학생/장학금' 뒤 동사까지 본다.
function contestCategory(title) {
  return /장학생\s*(선발|모집|추천)|장학금\s*(신청|지원|선발)/.test(title || "") ? "장학" : "공모전";
}

async function collectContestkorea() {
  const rows = [];
  let consecutiveExpired = 0;
  // CONTEST_MAX_PAGES: 콘코는 상세 요청이 많아 오래 돌면 점점 느려지는 일이 있어, 짧게 끊어 돌릴 때 쓴다.
  const maxPages = Number(process.env.CONTEST_MAX_PAGES) || HARD_MAX_PAGES;
  for (let p = 1; p <= maxPages; p++) {
    let list;
    try { list = await contestkorea.fetchList(p); }
    catch (e) { console.log(`콘코: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    let stop = false;
    for (const it of list) {
      let d;
      try { d = await contestkorea.fetchDetail(it.sourceUrl); }
      catch (e) { console.log(`콘코: 상세 요청 실패(${e.message}), 이 건 건너뜀 - ${it.sourceUrl}`); continue; } // 한 건 실패로 전체가 죽지 않게
      consecutiveExpired = isExpired(d.deadline) ? consecutiveExpired + 1 : 0;
      if (consecutiveExpired >= CONSECUTIVE_EXPIRED_STOP) { stop = true; break; }
      if ((d.field || "").includes("배우") && (d.field || "").includes("오디션")) continue; // 이력에 안 맞는 분야(오디션·단역 등) 제외
      const elig = contestEligibility(d.target, d.rawText);
      if (!elig.forUniv) continue; // 대학생 대상 아니면 수집 제외
      // "OO 거주자만/시민만" 같은 지역 제한 문구가 있으면, 아직 지역을 못 뽑아서(LLM 몫) 잘못 "가능"으로
      // 뜨지 않게 확인 필요로 둔다. (애매하면 확인 필요로, 제품 결정)
      const hasRegionRestriction = /거주자|관내 거주|주민만|시민 및/.test(d.target + d.rawText) || isLocalGovOrg(d.host);
      const category = contestCategory(d.title || it.title);
      // 본문(참가조건 줄글)을 저장해 둔다. 학년·전공·재학 제한은 자유문장에만 있어 이후 LLM(parse-new.js)이 읽는다.
      const eligibility = { ...elig, rawText: (d.rawText || "").replace(/\s+/g, " ").trim().slice(0, 1500) };
      rows.push({ title: d.title || it.title, org: d.host, category, track: category === "장학" ? "scholarship" : "activity", source: "콘테스트코리아", url: it.sourceUrl, deadline: d.deadline, posted_at: today, parse_status: hasRegionRestriction ? "needs_review" : "curated", eligibility });
      await sleep(350);
    }
    if (stop) { console.log(`콘코: 연속 마감 ${CONSECUTIVE_EXPIRED_STOP}건, 페이지 ${p}에서 중단`); break; }
  }
  return rows;
}

async function collectWevity() {
  const rows = [];
  const seenIx = new Set();
  let consecutiveExpired = 0;
  for (let p = 1; p <= HARD_MAX_PAGES; p++) {
    let list;
    try { list = await wevity.fetchList(p); }
    catch (e) { console.log(`위비티: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    let stop = false, newInPage = 0;
    for (const it of list) {
      if (seenIx.has(it.ix)) continue; // mode=ing 뷰는 페이지가 겹쳐 나올 수 있어 ix로 중복 제거
      seenIx.add(it.ix);
      newInPage++;
      consecutiveExpired = isExpired(it.deadline) ? consecutiveExpired + 1 : 0;
      if (consecutiveExpired >= CONSECUTIVE_EXPIRED_STOP) { stop = true; break; }
      rows.push({ title: it.title, org: "", category: "공모전", track: "activity", source: "위비티", url: it.sourceUrl, deadline: it.deadline, posted_at: today, parse_status: "curated", eligibility: { ...base, forUniv: true, text: `분야: ${it.cats}` } });
    }
    if (stop) { console.log(`위비티: 연속 마감 ${CONSECUTIVE_EXPIRED_STOP}건, 페이지 ${p}에서 중단`); break; }
    if (newInPage === 0) break; // 새 공고 없는 페이지 = 더 볼 것 없음(중복 페이지 낭비 방지)
    await sleep(300);
  }
  return rows;
}

async function collectBusan() {
  const rows = [];
  // 부산청년플랫폼은 게시글에 마감일이 없어(상시 성격) 연속마감감지가 안 통한다. 게시판 자체가 작아서(수십 건)
  // 빈 페이지를 만나면 자연히 멈춘다 - 그래도 절대 상한은 같이 둔다.
  for (let p = 1; p <= 10; p++) {
    let list;
    try { list = await busan.fetchList(p); }
    catch (e) { console.log(`부산: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    for (const it of list) {
      // 지역(부산)이 확실하고 대학생 대상이라 판정 가능(curated). 학년·전공 등 세부는 원문 확인 몫이지만,
      // 안 읽은 조건은 무관으로 두는 부분판정 원칙상 공고 전체를 확인필요로 묶지 않는다(부산 유저=가능, 타지역=불가).
      rows.push({ title: it.title, org: it.dept, category: boardCategory(it.title), track: "activity", source: "부산청년플랫폼", url: it.sourceUrl, deadline: titleDeadline(it.title, it.postedAt), posted_at: it.postedAt || null, parse_status: "curated", eligibility: { ...base, regions: ["부산"], forUniv: true, text: `담당: ${it.dept}` } });
    }
    await sleep(300);
  }
  return rows;
}

// 서울 청년몽땅정보통: 부산청년플랫폼의 서울판. 게시글에 마감일이 구조 필드로 없어 needs_review로,
// 지역은 서울로 둔다. 게시판이 작아(수십 건) 빈 페이지에서 자연히 멈춘다.
async function collectSeoul() {
  const rows = [];
  for (let p = 1; p <= 10; p++) {
    let list;
    try { list = await seoul.fetchList(p); }
    catch (e) { console.log(`서울: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    for (const it of list) {
      // 지역(서울) 확실 + 대학생 대상이라 판정 가능(curated). 부분판정 원칙(위 부산과 동일).
      rows.push({ title: it.title, org: "서울시", category: boardCategory(it.title), track: "activity", source: "서울청년몽땅정보통", url: it.sourceUrl, deadline: titleDeadline(it.title, it.postedAt), posted_at: it.postedAt, parse_status: "curated", eligibility: { ...base, regions: ["서울"], forUniv: true, text: "" } });
    }
    await sleep(300);
  }
  return rows;
}

// 대구·경북은 생활권이 묶여 있어(사용자 지정), 두 소스 다 regions에 대구+경상을 같이 태그한다.
// 대구 사용자도 경북청년포털을, 경북(경상) 사용자도 대구청년센터를 서로 보게 한다.
const DAEGU_GYEONGBUK_REGIONS = ["대구", "경상"];

// 포항청춘센터: 대구-경북 생활권에서 포항시 자체 공지를 추가로 붙인다(부산의 구/군 통합공지 대응 성격).
// 목록에 마감일이 없고(등록일만) 총 게시물이 많아(287건, 20페이지) 만료 판별로 못 멈추니, 최근 것만 보게
// 페이지 상한을 작게 둔다(실측: 한 페이지가 이미 반 년 치라 3페이지면 충분히 최신).
async function collectPohang() {
  const rows = [];
  for (let p = 1; p <= 3; p++) {
    let list;
    try { list = await pohang.fetchList(p); }
    catch (e) { console.log(`포항: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    for (const it of list) {
      rows.push({ title: it.title, org: "포항청춘센터", category: boardCategory(it.title), track: "activity", source: "포항청춘센터", url: it.sourceUrl, deadline: titleDeadline(it.title, it.postedAt), posted_at: it.postedAt || null, parse_status: "curated", eligibility: { ...base, regions: DAEGU_GYEONGBUK_REGIONS, forUniv: true, text: "" } });
    }
    await sleep(300);
  }
  return rows;
}

// 청년e끌림(경북청년포털): 부산·서울과 달리 지원대상(policyScl)이 정책 DB 필드로 따로 와서 curated로 둔다.
// 게시판 자체가 작아(41건, 약 5페이지) 페이지가 비면 자연히 멈춘다.
async function collectGyeongbuk() {
  const rows = [];
  for (let p = 1; p <= 6; p++) {
    let list;
    try { list = await gyeongbuk.fetchList(p); }
    catch (e) { console.log(`경북: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    for (const it of list) {
      rows.push({ title: it.title, org: it.org, category: policyCategory(it.title), track: "activity", source: "경북청년포털", url: it.sourceUrl, deadline: it.deadline, posted_at: null, parse_status: "curated", eligibility: { ...base, regions: DAEGU_GYEONGBUK_REGIONS, forUniv: true, text: `${it.target} ${it.content}`.replace(/\s+/g, " ").trim().slice(0, 500) } });
    }
    await sleep(300);
  }
  return rows;
}

// 대구광역시 청년센터 공지: 부산청년플랫폼의 대구 대응. 등록일이 어디에도 없어 오래된 글을 가릴 수 없으니
// 최근 글(3페이지 24건, 약 한 달 치)만 본다. 접수기간이 있으면 마감으로 쓴다.
async function collectDaegu() {
  const rows = [];
  for (let p = 1; p <= 3; p++) {
    let list;
    try { list = await daegu.fetchList(p); }
    catch (e) { console.log(`대구: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!list.length) break;
    for (const it of list) {
      rows.push({ title: it.title, org: "대구청년센터", category: boardCategory(it.title), track: "activity", source: "대구청년센터", url: it.sourceUrl, deadline: it.deadline, posted_at: null, parse_status: "curated", eligibility: { ...base, regions: DAEGU_GYEONGBUK_REGIONS, forUniv: true, text: it.period } });
    }
    await sleep(300);
  }
  return rows;
}

// 목록 API 한 페이지를 최대 3번 시도한다. 한 페이지만 빠져도 그 안의 공고가 '내려간 것'처럼 보이기 때문이다.
async function tryPage(fn) {
  for (let k = 1; ; k++) {
    try { return await fn(); } catch (e) { if (k === 3) throw e; await sleep(1500 * k); }
  }
}

// 반환: { rows, listed(목록에서 본 모든 주소), complete(끝까지 다 받았는지) }. 다 받았을 때만 내려간 공고를 정리한다.
async function collectLinkareer() {
  const rows = [], listed = new Set(), dropped = new Set();
  let total = 0, complete = true;
  for (const t of linkareer.TYPES) {
    let typeTotal = 0;
    for (let p = 1; p <= LINKAREER_MAX_PAGES; p++) {
      let items, totalCount;
      try { ({ items, totalCount } = await tryPage(() => linkareer.fetchList(t.id, p, LINKAREER_PAGE_SIZE))); }
      catch (e) { console.log(`링커리어(유형${t.id}): 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); complete = false; break; }
      typeTotal = totalCount;
      if (!typeTotal) complete = false;
      for (const it of items) {
        listed.add(it.sourceUrl);
        const category = linkareerCategory(it, t);
        if (!category) { dropped.add(it.sourceUrl); continue; }
        const parseStatus = isLocalGovOrg(it.org) ? "needs_review" : "curated";
        rows.push({ title: it.title, org: it.org, category, track: "activity", source: "링커리어", url: it.sourceUrl, deadline: it.deadline, posted_at: it.postedAt, parse_status: parseStatus, eligibility: { ...base, regions: deriveRegionFromDistrict(`${it.title} ${it.org || ""}`), forUniv: true, majorCorp: isMajorCorp(it.org, it.orgType), text: "" } });
      }
      if (p * LINKAREER_PAGE_SIZE >= totalCount) break;
      await sleep(300);
    }
    total += typeTotal;
  }
  return { rows, listed, dropped, complete: complete && isComplete(listed.size, total, 0.01) };
}

// 링커리어 공고의 카테고리. 받지 않을 것이면 null.
function linkareerCategory(it, t) {
  if (!it.forUniv) return null; // 청소년 전용 등 대학생 대상 아니면 수집 제외
  if (it.isNoise) return null; // 친목·스포츠레저 캐주얼 동아리(이력에 안 맞음) 제외
  if (isFinanceSales(it.title, it.org)) return null; // 보험·자산관리 영업조직의 금융 스쿨류
  // 올린 쪽이 동아리라고 밝힌 것. 동아리는 아예 안 받는다(사용자 결정 2026-12).
  // 공모전은 누가 올렸든 누구나 참가할 수 있어 남긴다(학교 사업단이 기관 유형을 동아리로 잘못 고르는 경우가 있음).
  if (it.orgType === "동아리/학생자치단체" && t.category !== "공모전") return null;
  if (isClubNoise(`${it.title} ${it.org || ""}`)) return null; // 제목 기반: 동아리·소모임·스터디 부원 모집
  if (t.category !== "대외활동") return t.category;
  const c = classifyActivity(it.title, it.org, t.id);
  if (c === "동아리") return null;
  return c === "대외활동" && isBrandPromo(it.title, it.org, { major: isMajorCorp(it.org, it.orgType), orgType: it.orgType }) ? "체험단" : c;
}

// 온통청년: 지역이 이미 구조 필드로 와서(실측 확인) 규칙만으로 충분 - needs_review로 낮추지 않는다.
// 활동·혜택·장학은 제목과 중분류로 나눈다(policy.js).
async function collectYouthcenter() {
  const rows = [], listed = new Set();
  let total = 0, complete = true;
  for (let p = 1; p <= YOUTHCENTER_MAX_PAGES; p++) {
    let items, totalCount;
    try { ({ items, totalCount } = await tryPage(() => youthcenter.fetchList(p, 100, today))); }
    catch (e) { console.log(`온통청년: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); complete = false; break; }
    total = totalCount;
    for (const it of items) {
      listed.add(it.sourceUrl);
      // enrollment: 참여제외대상에 "재학생"이 있으면 휴학·졸업예정만(실측 확인).
      // 지역: zipCd에서 온 것(it.regions) + 제목·기관명에서 뽑은 것을 합친다. zipCd가 비어 무관([])으로
      // 오는 경우가 있어, "광주청년..." 같은 제목의 지자체 정책이 전국으로 잘못 뜨는 걸 제목으로 보완한다.
      const regions = [...new Set([...it.regions, ...deriveRegionFromDistrict(`${it.title} ${it.org || ""}`)])];
      rows.push({ closed: it.closed, title: it.title, org: it.org, category: policyCategory(it.title, it.mclsfNm), track: "activity", source: "온통청년", url: it.sourceUrl, deadline: it.deadline, posted_at: it.postedAt, parse_status: "curated", eligibility: { ...base, regions, enrollment: it.enrollment, forUniv: true, text: it.text.slice(0, 300) } });
    }
    if (p * 100 >= totalCount) break;
    await sleep(300);
  }
  return { rows, listed, complete: complete && isComplete(listed.size, total) };
}

// 한국장학재단: 월 1회 갱신 스냅샷(1,850건). 성적·소득 기준이 자유문장이라 규칙으로 못 뽑아
// 장학은 needs_review(확인 필요)로 두고, 성적·소득 조건을 카드 근거(text)로 보여준다.
async function collectScholarship() {
  const rows = [];
  for (let p = 1; p <= 20; p++) {
    let items, totalCount;
    try { ({ items, totalCount } = await scholarship.fetchList(p, 100)); }
    catch (e) { console.log(`장학재단: 목록(페이지 ${p}) 요청 실패(${e.message}), 여기까지만 수집`); break; }
    if (!items.length) break;
    for (const it of items) {
      // 지역은 org에서 뽑는다(인제군장학회->강원 등 로컬 장학이 아무한테나 안 뜨게, 전국재단->무관).
      // 성적·소득이 둘 다 '해당없음'(제한 없음)이면 판정 가능(curated). 실제 성적/소득 기준이 있으면
      // 아직 그 값을 못 뽑으니 확인 필요로 둔다.
      const jfNoLimit = (it.text || "").includes("성적: 해당없음") && (it.text || "").includes("소득: 해당없음");
      rows.push({ title: it.title, org: it.org, category: "장학", track: "scholarship", source: "한국장학재단", url: it.url, deadline: it.deadline, posted_at: today, parse_status: jfNoLimit ? "curated" : "needs_review", eligibility: { ...base, regions: deriveRegionFromDistrict(`${it.title} ${it.org || ""}`), forUniv: true, text: it.text.slice(0, 300) } });
    }
    if (p * 100 >= totalCount) break;
    await sleep(300);
  }
  return rows;
}

// DB 공고를 전부 가져온다. Supabase는 한 번에 1000행까지만 주고, 순서를 정하지 않으면 페이지 사이로 행이 샌다.
async function fetchExisting() {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("postings").select("id,url,title,org,source,category,deadline,posted_at,eligibility").order("id").range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return rows;
  }
}

async function inChunks(list, size, fn) {
  for (let i = 0; i < list.length; i += size) {
    const { error } = await fn(list.slice(i, i + size));
    if (error) throw error;
  }
}

// 링커리어 목록에서 사라진 공고가 정말 지워졌는지 원문을 열어 확인한다(동시 4개, 한 번에 300건까지).
async function confirmRemoved(rows) {
  const queue = rows.slice(0, 300), gone = [];
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let r; (r = queue.shift());) if (await linkareer.isRemoved(r.url).catch(() => false)) gone.push(r);
  }));
  return gone;
}

async function run() {
  // CLI 인자로 특정 소스만 돌릴 수 있다(예: node batch/collect.js 콘코). 없으면 전체.
  // 소스 하나가 실패해도(일시적 5xx 등) 나머지 소스가 이미 모은 건 버리지 않는다(allSettled).
  const collectors = [
    ["콘코", collectContestkorea], ["위비티", collectWevity], ["부산", collectBusan], ["서울", collectSeoul],
    ["경북", collectGyeongbuk], ["대구", collectDaegu], ["포항", collectPohang],
    ["링커리어", collectLinkareer], ["온통청년", collectYouthcenter], ["장학재단", collectScholarship],
  ];
  const only = process.argv.slice(2);
  const picked = only.length ? collectors.filter(([n]) => only.includes(n)) : collectors;
  const names = picked.map(([n]) => n);
  // 소스를 순차로 돈다(병렬 아님). 콘코는 상세를 수백 번 요청하는데, 온통청년·장학재단의 대량 다운로드와
  // 동시에 돌면 네트워크가 포화돼 콘코 연결이 무더기로 끊긴다(fetch failed, 실측으로 확인). 순차면 콘코가
  // 경쟁 없이 안정적이다. 한 소스가 실패해도 나머지는 계속(각자 try/catch = allSettled와 같은 내구성).
  const groups = [];
  for (const [name, fn] of picked) {
    try { const g = await fn(); groups.push(Array.isArray(g) ? { rows: g } : g); }
    catch (e) { console.log(`${name}: 전체 실패(${e.message}), 0건으로 처리`); groups.push({ rows: [] }); }
  }
  const all = groups.flatMap((g) => g.rows);

  const existing = await fetchExisting();
  const { inserts, updates, removes, stats } = planSync(existing, all, today);
  // 원문에서 내려갔거나 이제 규칙상 안 받는 공고도 지운다(목록을 끝까지 받은 소스만).
  const of = (name) => groups[names.indexOf(name)];
  if (of("온통청년")?.complete) removes.push(...findMissing(existing, "온통청년", of("온통청년").listed).map((r) => ({ ...r, why: "내려감" })));
  const lk = of("링커리어");
  if (lk?.complete) {
    removes.push(...existing.filter((r) => lk.dropped.has(r.url)).map((r) => ({ ...r, why: "규칙상 제외" })));
    removes.push(...(await confirmRemoved(findMissing(existing, "링커리어", lk.listed))).map((r) => ({ ...r, why: "내려감" })));
  }
  const byWhy = removes.reduce((o, r) => ({ ...o, [`${r.source} ${r.why}`]: (o[`${r.source} ${r.why}`] || 0) + 1 }), {});
  console.log(`수집: ${names.map((n, i) => `${n} ${groups[i].rows.length}`).join(" + ")} = ${all.length}건`);
  console.log(`거름: 중복 ${stats.중복}, 마감 ${stats.마감}, 노이즈 ${stats.노이즈}`);
  console.log(`새로 넣음 ${inserts.length}건, 고침 ${updates.length}건, 지움 ${removes.length}건`, JSON.stringify(byWhy));
  // DRY_RUN=파일경로 로 돌리면 저장하지 않고 무엇이 바뀔지만 파일로 남긴다.
  if (process.env.DRY_RUN) { writeFileSync(process.env.DRY_RUN, JSON.stringify({ inserts, updates, removes })); console.log("미리보기만 저장:", process.env.DRY_RUN); return; }

  await inChunks(inserts, 500, (c) => supabase.from("postings").upsert(c, { onConflict: "url", ignoreDuplicates: true }));
  await inChunks(updates, 500, (c) => supabase.from("postings").upsert(c, { onConflict: "url" }));
  await inChunks(removes, 200, (c) => supabase.from("postings").delete().in("id", c.map((r) => r.id)));

  // 수집 뒤 만료(D-day 지난) 공고 정리. DB 갱신 때마다 지원 불가한 옛 공고를 지운다(방금 받은 유효 공고는 영향 없음).
  const purged = await purgeExpired(supabase, true);
  console.log(`만료 삭제 ${purged.count}건`, JSON.stringify(purged.bySrc));
}

run().catch((e) => { console.error("수집 실패:", e.message); process.exit(1); });
