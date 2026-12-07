// What the guest recruiter searches for first, in plain English, per target role.
const QUERIES = {
  frontend: "someone who builds accessible user interfaces",
  backend: "someone who builds reliable backend APIs",
  full_stack: "someone who builds full stack web apps end to end",
  ai_ml: "someone who builds machine learning and AI features",
  database: "someone who designs and tunes databases",
} as const;

const FALLBACK = "a junior engineer who ships working software";

/** Accepts the start screen's keys ("full_stack") and free profile text ("Full Stack Developer"). */
export function suggestedQuery(role: string | null | undefined): string {
  const text = (role ?? "").toLowerCase().replace(/[_/-]+/g, " ");
  if (/full\s*stack/.test(text)) return QUERIES.full_stack;
  if (/front/.test(text)) return QUERIES.frontend;
  if (/back/.test(text)) return QUERIES.backend;
  if (/\b(ai|ml)\b|machine learning/.test(text)) return QUERIES.ai_ml;
  if (/database|\bdata\b|\bdba\b/.test(text)) return QUERIES.database;
  return FALLBACK;
}
