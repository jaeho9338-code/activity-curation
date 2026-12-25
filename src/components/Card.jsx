import { daysLeft, ddayLabel } from "../deadline";
import { categoryLabel } from "../constants";

// 들어온 지 3일이 안 된 공고에 "새 공고" 표시를 단다.
const isNew = (at) => !!at && Date.now() - new Date(at) < 3 * 86400000;

// 카드 하단에 보여줄 한 줄(상태별로 다르게)
function reasonText(item) {
  // 확인 필요: 근거 원문이 있으면 붙이고, 없으면 대시 없이 "확인 필요"만(빈 대시 방지).
  if (item.status === "review") return item.eligibilityText ? `확인 필요 — ${item.eligibilityText}` : "확인 필요";
  if (item.status === "near") {
    const f = item.failed[0];
    return `이것만 맞으면 가능: ${f.label} ${f.req} (내 조건 ${f.mine})`;
  }
  if (item.status === "ineligible") {
    return "안 맞는 조건 — " + item.failed.map((f) => `${f.label} ${f.req}`).join(", ");
  }
  return item.eligibilityText;
}

export default function Card({ item, fav, onToggleFav, onOpen }) {
  const urgent = daysLeft(item.deadline) <= 7;
  return (
    <article className="card" onClick={onOpen}>
      <div className="card-top">
        <div className="card-top-left">
          <span className={"tag tag-" + item.category}>{categoryLabel(item.category)}</span>
          {item.majorCorp && <span className="tag tag-major">대기업</span>}
          {isNew(item.collectedAt) && <span className="tag tag-new">새 공고</span>}
        </div>
        <div className="card-top-right">
          <span className={"dday" + (urgent ? " urgent" : "")}>{ddayLabel(item.deadline)}</span>
          <button className={"star" + (fav ? " on" : "")} onClick={(e) => { e.stopPropagation(); onToggleFav(); }} title="즐겨찾기" aria-label="즐겨찾기">
            {fav ? "★" : "☆"}
          </button>
        </div>
      </div>
      <h4 className="card-title">{item.title}</h4>
      <p className="card-org">{[item.org, item.source].filter(Boolean).join(" · ")}</p>
      {reasonText(item) && <p className="card-reason">{reasonText(item)}</p>}
      <a className="apply" href={item.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>원문으로 가서 신청하기 →</a>
    </article>
  );
}
