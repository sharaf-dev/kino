declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    BUCKET: R2Bucket;
    KINO_ACCOUNTANT_USER_ID?: string;
    NVIDIA_API_KEY?: string;
    NVIDIA_MODEL?: string;
  }
}
