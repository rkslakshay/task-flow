/**
 * The optional demo accounts created by `npm run db:seed`. Each one is an ordinary account
 * with its own data; nothing is shared between them.
 */
export const DEMO_PASSWORD = "taskflow-demo";

export type DemoAccount = {
  email: string;
  name: string;
  persona: string;
  color: string;
  /** One line on who this person is. */
  summary: string;
  /** What is worth looking at in this account, and where. */
  highlights: { label: string; href: string }[];
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    email: "aisha@demo.taskflow.test",
    name: "Aisha Khan",
    persona: "Student",
    color: "#60a5fa",
    summary: "Balancing a database course, a final year project and café shifts.",
    highlights: [
      { label: "Focus history linked to coursework", href: "/focus" },
      { label: "A dissertation goal with milestones", href: "/goals" },
      { label: "A repeating lecture-notes review", href: "/tasks" },
    ],
  },
  {
    email: "ben@demo.taskflow.test",
    name: "Ben Carter",
    persona: "Software developer",
    color: "#2dd4bf",
    summary: "Shipping version 2.0 of a mobile app while reviewing his team's code.",
    highlights: [
      { label: "A release board with work in review", href: "/board" },
      { label: "Twelve weeks of completion trends", href: "/analytics" },
      { label: "An overdue bug to reschedule", href: "/planner" },
    ],
  },
  {
    email: "chloe@demo.taskflow.test",
    name: "Chloe Martin",
    persona: "Freelance designer",
    color: "#f472b6",
    summary: "Running a bakery rebrand, her portfolio and the business admin.",
    highlights: [
      { label: "Client deadlines across the month", href: "/calendar" },
      { label: "Unscheduled work to drag onto the calendar", href: "/calendar" },
      { label: "Project progress for three clients", href: "/projects" },
    ],
  },
  {
    email: "daniel@demo.taskflow.test",
    name: "Daniel Okafor",
    persona: "Team lead",
    color: "#fb923c",
    summary: "Planning next quarter, hiring two engineers and running 1:1s.",
    highlights: [
      { label: "A full day for the Day Planner to fit", href: "/planner" },
      { label: "A hiring goal two milestones in", href: "/goals" },
      { label: "Ask the assistant: “Am I overloaded?”", href: "/assistant" },
    ],
  },
  {
    email: "elena@demo.taskflow.test",
    name: "Elena Rossi",
    persona: "Fitness and home life",
    color: "#a78bfa",
    summary: "Training for a marathon, renovating a kitchen and learning Spanish.",
    highlights: [
      { label: "Four habits with long streaks", href: "/habits" },
      { label: "A marathon goal with a race-day milestone", href: "/goals" },
      { label: "Habit consistency in analytics", href: "/analytics" },
    ],
  },
];

export const isDemoEmail = (email: string) => DEMO_ACCOUNTS.some((a) => a.email === email.trim().toLowerCase());
