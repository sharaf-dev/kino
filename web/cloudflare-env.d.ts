declare namespace Cloudflare {
  interface Env {
    KINO_USERNAME?: string;
    KINO_PASSWORD_HASH?: string;
    KINO_WORKSPACE_ID?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
