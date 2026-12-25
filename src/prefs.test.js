import { test, expect, beforeEach } from "vitest";
import { loadPrefs, savePrefs } from "./prefs";
import { DEFAULT_PROFILE } from "./constants";

beforeEach(() => localStorage.clear());

test("처음엔 기본값이고 체험단·혜택은 꺼져 있다", () => {
  const p = loadPrefs();
  expect(p.profile).toEqual(DEFAULT_PROFILE);
  expect(p.cats.has("대외활동")).toBe(true);
  expect(p.cats.has("체험단")).toBe(false);
  expect(p.cats.has("혜택")).toBe(false);
});

test("저장한 조건과 카테고리를 그대로 되살린다", () => {
  savePrefs({ profile: { ...DEFAULT_PROFILE, region: "부산", grade: 3 }, showScholarship: true, cats: new Set(["공모전", "혜택"]) });
  const p = loadPrefs();
  expect(p.profile.region).toBe("부산");
  expect(p.profile.grade).toBe(3);
  expect(p.showScholarship).toBe(true);
  expect([...p.cats].sort()).toEqual(["공모전", "혜택"]);
});

test("저장값이 깨져 있어도 기본값으로 열린다", () => {
  localStorage.setItem("prefs", "{망가짐");
  expect(loadPrefs().profile).toEqual(DEFAULT_PROFILE);
  localStorage.setItem("prefs", JSON.stringify({ profile: "x", off: 3 }));
  expect(loadPrefs().cats.has("대외활동")).toBe(true);
});
