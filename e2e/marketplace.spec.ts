import { expect, test } from "@playwright/test";
import { API, publishedCandidate, recruiter, uiLogin } from "./api";

test("recruiter finds a candidate by meaning, bids with terms, candidate accepts, recruiter confirms", async ({ page, request }) => {
  const name = `Ada E2E ${Date.now() % 100000}`;
  const candidate = await publishedCandidate(request, {
    fullName: name,
    role: "Frontend Engineer",
    skills: ["React", "TypeScript", "Accessibility", "Next.js"],
  });
  const company = await recruiter(request, "E2E Labs");

  // Recruiter: semantic search with a paraphrased job description
  await uiLogin(page, company.email);
  await page.goto("/dashboard/company/search");
  await page.getByPlaceholder("e.g. AI ML FastAPI RAG").fill("someone who builds accessible user interfaces");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Semantic vector match (BERT embeddings + pgvector)")).toBeVisible();
  await expect(page.getByText(name).first()).toBeVisible();

  // Bid with salary terms from the candidate profile
  await page.goto(`/dashboard/company/candidate?candidateId=${candidate.candidateId}`);
  await page.getByRole("button", { name: "Invite to Interview" }).click();
  await page.getByPlaceholder("120000").fill("150000");
  await page.getByPlaceholder("180000").fill("200000");
  await page.getByPlaceholder("Remote Fridays, Laptop, Mentorship").fill("Laptop, Mentorship");
  await page.getByRole("button", { name: "Send Interview Request" }).click();
  await expect(page.getByRole("button", { name: "Invite Sent" })).toBeVisible();

  // Candidate: notification, bid terms, accept
  await uiLogin(page, candidate.email);
  await expect(page.getByRole("button", { name: /1 unread notification/ })).toBeVisible({ timeout: 40_000 });
  await page.goto("/dashboard/student/requests");
  await expect(page.getByText("PKR 150,000 - 200,000 / month")).toBeVisible();
  await expect(page.getByText("Mentorship")).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Accepted (1)" })).toBeVisible();

  // Recruiter: sees acceptance and confirms the interview
  await uiLogin(page, company.email);
  await page.goto("/dashboard/company/offers");
  await page.getByRole("button", { name: /^Accepted/ }).click();
  await page.getByRole("button", { name: "Confirm interview" }).click();
  await expect(page.getByText("Interview confirmed").first()).toBeVisible();

  const reputation = await (
    await request.get(`${API}/api/v1/recruiter/reputation`, { headers: { Authorization: `Bearer ${company.token}` } })
  ).json();
  expect(reputation.response_rate).toBe(100);
});
