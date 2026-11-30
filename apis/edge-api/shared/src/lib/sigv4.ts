import { createHash, createHmac } from "node:crypto";

/**
 * Signs one AWS request (SigV4) with `node:crypto`, for the two calls whose shape is fixed: a live publish and the
 * driver PIN ticket (124). `live/sign.test.ts` pins it to the AWS sdk's own output.
 */
export interface SigningCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
}

export interface AwsRequest {
  service: string;
  host: string;
  path: string;
  region: string;
  body: string;
  /** Lower-case names; signed as given. `content-type` belongs here. */
  headers: Record<string, string>;
}

const sha256 = (data: string): string => createHash("sha256").update(data, "utf8").digest("hex");
const hmac = (key: Buffer | string, data: string): Buffer => createHmac("sha256", key).update(data, "utf8").digest();

/** Basic ISO 8601 with no milliseconds, e.g. `20261005T031244Z`. */
function amzDate(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** The headers to send with a POST, `authorization` included. */
export function signAwsPost(req: AwsRequest, credentials: SigningCredentials, now: Date = new Date()): Record<string, string> {
  const timestamp = amzDate(now);
  const date = timestamp.slice(0, 8);

  // Header names lower-case and in byte order - both required of the canonical form.
  const bodyHash = sha256(req.body);
  const headers: Record<string, string> = { ...req.headers, host: req.host, "x-amz-content-sha256": bodyHash, "x-amz-date": timestamp };
  if (credentials.sessionToken) headers["x-amz-security-token"] = credentials.sessionToken;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n]}\n`).join("");
  const signedHeaders = names.join(";");

  const canonicalRequest = ["POST", req.path, "", canonicalHeaders, signedHeaders, bodyHash].join("\n");
  const scope = `${date}/${req.region}/${req.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", timestamp, scope, sha256(canonicalRequest)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, date), req.region), req.service), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");

  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}
