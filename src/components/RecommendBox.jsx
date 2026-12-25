import { useState, useEffect } from "react";
import { fetchRecommendations } from "../recommendClient";
import { describeProfile } from "../describeProfile";
import Card from "./Card";

const STEPS = ["문장 이해", "지원 가능 추리기", "순위·이유"];

// 자연어로 원하는 걸 쓰면 LLM이 '지원 가능한 것' 중에서 의도(경쟁률·스펙·전공무관 등)에 맞는 걸 골라준다.
// 돌려받는 건 공고 id + 추천 이유뿐이라, 화면이 이미 가진 공고에 붙여 카드로 보여준다.
export default function RecommendBox({ postings, favorites, onToggleFav, onOpen }) {
  const [prompt, setPrompt] = useState("");
  const [follow, setFollow] = useState("");   // 추천받은 뒤 이어서 하는 말
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null); // { profile, candidateCount, results:[{id,reason}] }
  const [step, setStep] = useState(0);

  // 로딩 5~10초 동안 "지금 뭐 하는 중"을 단계로 보여준다(Perplexity식 대기 채우기).
  useEffect(() => {
    if (!loading) { setStep(0); return; }
    const t1 = setTimeout(() => setStep(1), 2500);
    const t2 = setTimeout(() => setStep(2), 5500);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [loading]);

  const byId = new Map(postings.map((p) => [p.id, p]));

  // 앞 결과를 같이 보내면 그 조건에 이어서 고르고, 안 보내면 처음부터 고른다.
  const ask = async (text, previous) => {
    if (!text.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetchRecommendations(text.trim(), previous);
      const shownIds = [...(previous?.shownIds || []), ...r.results.map((x) => x.id)];
      setResult({ ...r, shownIds });
      setFollow("");
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const submit = () => ask(prompt);
  const submitFollow = () => ask(follow, { profile: result.profile, shownIds: result.shownIds });

  // 돌려받은 id를 화면 공고에 매칭하고 이유를 단다. 못 찾은 id는 건너뛴다.
  const cards = (result?.results || [])
    .map((r) => ({ item: byId.get(r.id), reason: r.reason }))
    .filter((x) => x.item);

  return (
    <section className="ai-box">
      <div className="ai-head">
        <h3>AI에게 물어보기</h3>
        <p>원하는 걸 문장으로 적어줘. 지원 가능한 것 중에 딱 맞는 걸 골라줄게.</p>
      </div>
      <textarea
        className="ai-input"
        rows={3}
        maxLength={500}
        placeholder="예: 서울 사는 경영학과 3학년이야. 방학 동안 할 수 있는 대기업·공공기관 주관 대외활동 위주로, 경쟁률 높고 스펙에 확실히 도움될 걸 추천해줘"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
      />
      <div className="ai-actions">
        <button className="ai-btn" onClick={submit} disabled={loading || !prompt.trim()}>
          {loading ? "고르는 중…" : "추천받기"}
        </button>
      </div>

      {loading && (
        <div className="ai-steps">
          {STEPS.map((label, i) => (
            <span key={i} className={"ai-step" + (i < step ? " done" : i === step ? " on" : "")}>
              <span className="n">{i < step ? "✓" : i + 1}</span>{label}
            </span>
          ))}
        </div>
      )}

      {error && <p className="ai-error">추천을 못 받았어요: {error}</p>}
      {result && !loading && (
        <div className="ai-results">
          <p className="ai-summary">지원 가능한 {result.candidateCount}건 중에서 골랐어요.</p>
          {describeProfile(result.profile).length > 0 && (
            <div className="ai-understood" aria-label="알아들은 조건">
              {describeProfile(result.profile).map((t) => <span key={t}>{t}</span>)}
            </div>
          )}
          {result.relaxed?.length > 0 && (
            <p className="ai-note">제목에 "{result.relaxed.join(", ")}"가 들어간 공고가 적어서, 비슷한 것까지 찾았어요.</p>
          )}
          {cards.length === 0 ? (
            <p className="empty">딱 맞는 걸 못 찾았어요. 문장을 바꿔서 다시 물어볼래?</p>
          ) : (
            <div className="cards">
              {cards.map(({ item, reason }) => (
                <div key={item.id} className="ai-card">
                  <div className="ai-reason">{reason}</div>
                  <Card item={item} fav={favorites.has(item.id)} onToggleFav={() => onToggleFav(item.id)} onOpen={() => onOpen(item)} />
                </div>
              ))}
            </div>
          )}
          <div className="ai-follow">
            <input
              className="ai-input"
              aria-label="이어서 말하기"
              placeholder='이어서 말하기. 예: 서포터즈는 빼줘 / 다른 거 보여줘'
              maxLength={500}
              value={follow}
              onChange={(e) => setFollow(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) submitFollow(); }}
            />
            <button className="ai-btn" onClick={submitFollow} disabled={!follow.trim()}>다시 고르기</button>
          </div>
        </div>
      )}
    </section>
  );
}
