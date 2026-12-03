import { APIRequestContext, Page, expect } from "@playwright/test";

export const API = process.env.E2E_API_URL ?? "http://localhost:8000";
export const PASSWORD = "password123";

export function uniqueEmail(prefix: string) {
  return `e2e-${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

export async function signup(request: APIRequestContext, email: string, role: "candidate" | "recruiter") {
  const response = await request.post(`${API}/auth/signup`, { data: { email, password: PASSWORD, role } });
  expect(response.status()).toBe(201);
  return (await response.json()).access_token as string;
}

const SENTENCES = [
  "I would clarify requirements and expected load first.",
  "Typed schemas validate every request before business logic runs.",
  "Indexes on the main lookup columns keep hot queries fast.",
  "Hot reads go through a cache with explicit invalidation.",
  "Timeouts and bounded retries protect against slow dependencies.",
  "Edge cases like empty input and duplicates get their own tests.",
  "After release I watch latency percentiles and error rates.",
  "Idempotency keys make retried writes safe.",
  "Background jobs keep requests fast.",
  "Structured logs with request IDs make incidents traceable.",
];

function variedAnswer() {
  return [...SENTENCES].sort(() => Math.random() - 0.5).slice(0, 6).join(" ");
}

/**
 * Live-AI runs (E2E_LLM_ANSWERS=1, DEEPSEEK_API_KEY set): DeepSeek answers like a
 * strong student, so the real evaluator clears the publish gate. Filler text
 * scores about 40 with live AI and is blocked, which is the intended behaviour.
 */
async function llmAnswer(question: { question_text: string; question_type: string; expected_concepts?: string[] }) {
  const wantsCode = ["coding", "code_reasoning"].includes(question.question_type);
  let prompt =
    "You are a strong final-year computer science student in a technical interview. " +
    "Answer the question concisely and specifically (120-200 words), covering these concepts where relevant: " +
    `${(question.expected_concepts ?? []).join(", ")}.\n\nQuestion: ${question.question_text}`;
  if (wantsCode) prompt += "\n\nAfter the explanation, output the code inside one ```python block.";
  const response = await fetch(`${process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com"}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "deepseek-chat", messages: [{ role: "user", content: prompt }], max_tokens: 700 }),
  });
  if (!response.ok) throw new Error(`DeepSeek answer failed: ${response.status}`);
  const text: string = (await response.json()).choices[0].message.content.trim();
  if (wantsCode && text.includes("```")) {
    const parts = text.split("```");
    return { answer: (parts[0].trim() || text).slice(0, 11000), code: parts[1]?.replace(/^python/, "").trim() };
  }
  return { answer: text.slice(0, 11000), code: undefined };
}

const useLlmAnswers = process.env.E2E_LLM_ANSWERS === "1";

/** Candidate with a completed, published assessment (API only). */
export async function publishedCandidate(
  request: APIRequestContext,
  options: { fullName: string; role: string; skills: string[]; anonymous?: boolean }
) {
  const email = uniqueEmail("candidate");
  const token = await signup(request, email, "candidate");
  const headers = { Authorization: `Bearer ${token}` };
  const profile = await request.put(`${API}/profiles/candidate/me`, {
    headers,
    data: {
      full_name: options.fullName,
      university: "MAJU",
      degree: "BS Computer Science",
      graduation_year: 2026,
      gpa: 3.8,
      gpa_scale: 4,
      target_role: options.role,
      experience_level: "Student / Early Career",
      tech_stack: options.skills,
      skills: options.skills,
      profile_complete: true,
      anonymous_until_bid: options.anonymous ?? false,
    },
  });
  expect(profile.ok()).toBeTruthy();
  const detail = await (await request.post(`${API}/assessments/sessions`, { headers, data: {} })).json();
  const sessionId = detail.session.id;
  let question = detail.current_question;
  for (let guard = 0; question && guard < 20; guard += 1) {
    const payload: Record<string, unknown> = { assessment_question_id: question.id, duration_seconds: 240, metadata: {} };
    if (question.objective_question && question.objective_options?.length) {
      payload.selected_option_id = question.objective_options[0].id;
    } else if (useLlmAnswers) {
      const { answer, code } = await llmAnswer(question);
      payload.answer_text = answer;
      if (code) payload.code_text = code;
    } else {
      payload.answer_text = variedAnswer();
    }
    if (!payload.code_text && ["coding", "code_reasoning"].includes(question.question_type)) {
      payload.code_text = `def solve(x):\n    return x  # ${Math.random()}\n`;
    }
    const answered = await request.post(`${API}/assessments/sessions/${sessionId}/answers`, { headers, data: payload });
    expect(answered.ok()).toBeTruthy();
    question = (await answered.json()).next_question;
  }
  await request.post(`${API}/assessments/sessions/${sessionId}/finish`, { headers, data: {} });
  const report = await (await request.post(`${API}/evaluations/sessions/${sessionId}/generate`, { headers, data: {} })).json();
  const published = await request.post(`${API}/evaluations/reports/${report.id}/publish`, { headers });
  expect(published.ok(), `publish failed (score ${report.verified_score})`).toBeTruthy();
  return { email, token, candidateId: report.candidate_id as string };
}

export async function recruiter(request: APIRequestContext, company: string) {
  const email = uniqueEmail("recruiter");
  const token = await signup(request, email, "recruiter");
  await request.put(`${API}/profiles/company/me`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { company_name: company, industry: "Software" },
  });
  return { email, token };
}

export async function uiLogin(page: Page, email: string) {
  await page.goto("/login");
  await page.evaluate(() => window.localStorage.clear());
  await page.goto("/login");
  await page.getByPlaceholder("name@company.com").fill(email);
  await page.getByPlaceholder("Enter your password").fill(PASSWORD);
  await page.locator("button[type=submit]").click();
  await page.waitForURL(/\/dashboard\//);
}
