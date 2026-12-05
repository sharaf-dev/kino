declare namespace Cloudflare {
  interface Env {
    KINO_USERNAME?: string;
    KINO_PASSWORD_HASH?: string;
    KINO_WORKSPACE_ID?: string;
    OPENAI_API_KEY?: string;
    NVIDIA_API_KEY?: string;
    NVIDIA_MODEL?: string;
    KINO_REVIEW_MODEL?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
