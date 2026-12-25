import { CATEGORIES, DEFAULT_OFF, DEFAULT_PROFILE } from "./constants";

// 내 조건과 카테고리 선택을 이 브라우저에 기억한다(로그인이 없어 서버엔 안 보낸다).
// 켠 카테고리가 아니라 '끈' 카테고리를 저장한다. 나중에 카테고리가 늘어도 새 것이 저절로 보이게 하려는 것.
const KEY = "prefs";

export function loadPrefs() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* 없거나 깨졌으면 기본값 */ }
  const profile = { ...DEFAULT_PROFILE };
  for (const k of Object.keys(profile)) if (saved.profile?.[k] != null) profile[k] = saved.profile[k];
  const off = new Set(Array.isArray(saved.off) ? saved.off : DEFAULT_OFF);
  return { profile, showScholarship: !!saved.showScholarship, cats: new Set(CATEGORIES.filter((c) => !off.has(c))) };
}

export function savePrefs({ profile, showScholarship, cats }) {
  try { localStorage.setItem(KEY, JSON.stringify({ profile, showScholarship, off: CATEGORIES.filter((c) => !cats.has(c)) })); } catch { /* 저장 실패는 무시 */ }
}
