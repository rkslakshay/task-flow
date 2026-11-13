/**
 * Demo accounts created by `npm run db:seed`. The login page lists only the ones that
 * actually exist in the database, so a normal install never shows this list.
 */
export const DEMO_PASSWORD = "taskflow-demo";

export type DemoAccount = { email: string; name: string; persona: string; color: string };

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: "aisha@demo.taskflow.test", name: "Aisha Khan", persona: "Student", color: "#60a5fa" },
  { email: "ben@demo.taskflow.test", name: "Ben Carter", persona: "Software developer", color: "#2dd4bf" },
  { email: "chloe@demo.taskflow.test", name: "Chloe Martin", persona: "Freelance designer", color: "#f472b6" },
  { email: "daniel@demo.taskflow.test", name: "Daniel Okafor", persona: "Team lead", color: "#fb923c" },
  { email: "elena@demo.taskflow.test", name: "Elena Rossi", persona: "Fitness and home life", color: "#a78bfa" },
];
