declare namespace Cloudflare {
  interface Env {
    ACCOUNTANT_USER_ID?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
