import { test, expect } from "vitest";
import { groupByOrg } from "./groupByOrg";

const a = (id, org, category = "대외활동") => ({ id, org, category });

test("같은 기관이 3건 이상이면 첫 공고 아래로 접는다", () => {
  const g = groupByOrg([a(1, "BDAI"), a(2, "삼성"), a(3, "(주)BDAI"), a(4, "주식회사 bdai")]);
  expect(g.map((x) => x.lead.id)).toEqual([1, 2]);
  expect(g[0].rest.map((x) => x.id)).toEqual([3, 4]);
});

test("2건이면 그대로 두고, 기관 이름이 없으면 안 묶는다", () => {
  expect(groupByOrg([a(1, "X"), a(2, "X")])).toHaveLength(2);
  expect(groupByOrg([a(1, ""), a(2, ""), a(3, "")])).toHaveLength(3);
});

test("지자체·혜택은 같은 시가 여러 건이어도 안 묶는다", () => {
  expect(groupByOrg([1, 2, 3, 4].map((i) => a(i, "부산광역시", "지자체")))).toHaveLength(4);
});
