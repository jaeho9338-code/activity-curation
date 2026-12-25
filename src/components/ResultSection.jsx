import { useState } from "react";
import Card from "./Card";
import { groupByOrg } from "../groupByOrg";

const PAGE_SIZE = 10;

// 결과 한 섹션(가능/확인 필요/거의 가능). 비어 있으면 안 그린다.
// 한 번에 PAGE_SIZE개만 보여주고, "더보기"를 누르면 더 펼친다(실데이터가 많아 무한 스크롤 방지).
// 한 기관이 여러 개 올린 공고는 카드 하나로 접고, 누르면 펼친다.
export default function ResultSection({ id, title, items, cls, favorites, onToggleFav, onOpen }) {
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [openOrgs, setOpenOrgs] = useState(() => new Set());
  if (!items.length) return null;
  const groups = groupByOrg(items);
  const rest = groups.length - visible;
  const card = (it) => (
    <Card key={it.id} item={it} fav={favorites.has(it.id)} onToggleFav={() => onToggleFav(it.id)} onOpen={() => onOpen(it)} />
  );
  const toggle = (org) => setOpenOrgs((prev) => {
    const next = new Set(prev);
    if (!next.delete(org)) next.add(org);
    return next;
  });

  return (
    <div id={id} className={"section " + cls}>
      <h3 className="section-title">{title}<span className="count">{items.length}</span></h3>
      <div className="cards">
        {groups.slice(0, visible).map(({ lead, rest: more }) => more.length === 0 ? card(lead) : (
          <div key={lead.id} className="org-group">
            {card(lead)}
            <button className="org-more" aria-expanded={openOrgs.has(lead.org)} onClick={() => toggle(lead.org)}>
              {openOrgs.has(lead.org) ? "접기" : `${lead.org}의 다른 공고 ${more.length}건`}
            </button>
            {openOrgs.has(lead.org) && more.map(card)}
          </div>
        ))}
      </div>
      {rest > 0 && (
        <button className="fold" onClick={() => setVisible((v) => v + PAGE_SIZE)}>
          더보기 ({rest}건 더)
        </button>
      )}
    </div>
  );
}
