declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    FEED_SNAPSHOT_R2?: string;
  }
}
