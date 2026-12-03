import { expect, test } from "@playwright/test";
import { API, publishedCandidate, recruiter, uiLogin } from "./api";

test("anonymous candidate is revealed only to the recruiter who bids", async ({ page, request }) => {
  const name = `Zed Hidden ${Date.now() % 100000}`;
  const candidate = await publishedCandidate(request, {
    fullName: name,
    role: "Backend Developer",
    skills: ["Python", "FastAPI", "PostgreSQL"],
    anonymous: true,
  });
  const bidder = await recruiter(request, "Bidder Co");
  const other = await recruiter(request, "Other Co");

  await uiLogin(page, other.email);
  await page.goto(`/dashboard/company/candidate?candidateId=${candidate.candidateId}`);
  await expect(page.getByText(/Candidate #/).first()).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);

  const bid = await request.post(`${API}/api/v1/recruiter/invites`, {
    headers: { Authorization: `Bearer ${bidder.token}` },
    data: { candidate_id: candidate.candidateId, proposed_role: "Backend Intern" },
  });
  expect(bid.ok()).toBeTruthy();

  await uiLogin(page, bidder.email);
  await page.goto(`/dashboard/company/candidate?candidateId=${candidate.candidateId}`);
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await uiLogin(page, other.email);
  await page.goto(`/dashboard/company/candidate?candidateId=${candidate.candidateId}`);
  await expect(page.getByText(/Candidate #/).first()).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);
});
