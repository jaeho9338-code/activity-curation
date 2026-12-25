import { test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import RecommendBox from "./RecommendBox.jsx";
import { fetchRecommendations } from "../recommendClient";

vi.mock("../recommendClient", () => ({ fetchRecommendations: vi.fn() }));
const post = (id, title) => ({ id, title, org: "기관", source: "링커리어", category: "대외활동", url: "https://x.y", deadline: null, status: "eligible", failed: [] });
const profile = { region: "부산", grade: 3, majors: [], categories: ["대외활동"], excludeCategories: [], excludeKeywords: ["서포터즈"], includeKeywords: [], minDaysLeft: 14, bigOnly: true };
const setup = () => render(<RecommendBox postings={[post("a", "첫 공고"), post("b", "둘째 공고")]} favorites={new Set()} onToggleFav={() => {}} onOpen={() => {}} />);

beforeEach(() => vi.mocked(fetchRecommendations).mockReset());

test("알아들은 조건을 보여주고, 이어 말하면 앞 조건과 본 공고를 같이 보낸다", async () => {
  vi.mocked(fetchRecommendations)
    .mockResolvedValueOnce({ profile, candidateCount: 9, relaxed: ["해외 탐방"], results: [{ id: "a", reason: "이유1" }] })
    .mockResolvedValueOnce({ profile, candidateCount: 8, relaxed: [], results: [{ id: "b", reason: "이유2" }] });
  setup();
  fireEvent.change(screen.getByPlaceholderText(/^예:/), { target: { value: "부산 3학년" } });
  fireEvent.click(screen.getByText("추천받기"));
  await screen.findByText("첫 공고");
  for (const t of ["부산", "3학년", "대기업·큰 기관만", "마감 14일 이상 남은 것", '"서포터즈" 제외']) expect(screen.getByText(t)).toBeInTheDocument();
  expect(screen.getByText(/비슷한 것까지 찾았어요/)).toBeInTheDocument();
  expect(fetchRecommendations).toHaveBeenLastCalledWith("부산 3학년", undefined);

  fireEvent.change(screen.getByLabelText("이어서 말하기"), { target: { value: "다른 거 보여줘" } });
  fireEvent.keyDown(screen.getByLabelText("이어서 말하기"), { key: "Enter" });
  await screen.findByText("둘째 공고");
  expect(fetchRecommendations).toHaveBeenLastCalledWith("다른 거 보여줘", { profile, shownIds: ["a"] });
});

test("실패하면 이유를 보여주고 앞 결과는 남긴다", async () => {
  vi.mocked(fetchRecommendations)
    .mockResolvedValueOnce({ profile, candidateCount: 9, relaxed: [], results: [{ id: "a", reason: "이유1" }] })
    .mockRejectedValueOnce(new Error("AI 서버가 지금 붐벼요."));
  setup();
  fireEvent.change(screen.getByPlaceholderText(/^예:/), { target: { value: "부산" } });
  fireEvent.click(screen.getByText("추천받기"));
  await screen.findByText("첫 공고");
  fireEvent.change(screen.getByLabelText("이어서 말하기"), { target: { value: "더" } });
  fireEvent.click(screen.getByText("다시 고르기"));
  await waitFor(() => expect(screen.getByText(/지금 붐벼요/)).toBeInTheDocument());
  expect(screen.getByText("첫 공고")).toBeInTheDocument();
});
