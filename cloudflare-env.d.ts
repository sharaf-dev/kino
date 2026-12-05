declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    BUCKET: R2Bucket;
    KINO_ACCOUNTANT_USER_ID?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
  }
}
