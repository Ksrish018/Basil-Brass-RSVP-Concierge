// Central place for environment variables. Keys are read here only and never logged.

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const config = {
  appEnv: (env("APP_ENV") ?? "test") as "test" | "live",

  supabaseUrl: env("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: env("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: env("SUPABASE_SERVICE_ROLE_KEY"),

  resendApiKey: env("RESEND_API_KEY"),
  resendWebhookSecret: env("RESEND_WEBHOOK_SECRET"),
  emailFrom: env("EMAIL_FROM"),
  /** Where guest replies go (e.g. rsvp@<id>.resend.app without a custom domain). */
  emailReplyTo: env("EMAIL_REPLY_TO"),

  portkeyApiKey: env("PORTKEY_API_KEY"),
  portkeyConfigId: env("PORTKEY_CONFIG_ID"),
  anthropicApiKey: env("ANTHROPIC_API_KEY"),
  geminiApiKey: env("GEMINI_API_KEY"),

  langfusePublicKey: env("LANGFUSE_PUBLIC_KEY"),
  langfuseSecretKey: env("LANGFUSE_SECRET_KEY"),
  langfuseHost: env("LANGFUSE_HOST") ?? "https://cloud.langfuse.com",

  cronSecret: env("CRON_SECRET"),
  dailyLlmBudgetInr: Number(env("DAILY_LLM_BUDGET_INR") ?? "200"),
  ownerEmails: (env("OWNER_EMAILS") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
};

export const hasSupabase = () => !!(config.supabaseUrl && config.supabaseServiceKey);
export const hasResend = () => !!(config.resendApiKey && config.emailFrom);
export const hasModel = () =>
  !!(config.portkeyApiKey || config.anthropicApiKey || config.geminiApiKey);
export const hasLangfuse = () => !!(config.langfusePublicKey && config.langfuseSecretKey);

/** Hard caps (PRD 11 Q4). */
export const CAPS = {
  maxReminders: 2,
  maxClarifications: 1,
  // PRD worst case is 2 parses (reply + clarification); one more is allowed so an accepted
  // guest can change their answer before close (R11). Beyond that, replies are flagged.
  maxParsesPerGuest: 3,
  emailCeiling: (guests: number) => 5 * guests + 10,
  sendTries: 4,
  sendsPerSecond: 8,
  stalledTickMs: 3 * 60_000,
  reportGraceMs: 2 * 60_000,
  inboundBodyRetentionDays: 30,
  demoRetentionHours: 24,
};

export const PARSER_MODEL = "claude-haiku-5-5";
// Google retires Gemini model ids for new accounts; override with GEMINI_MODEL when that happens.
export const FALLBACK_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
export const PROMPT_VERSION = "parse-v1";
