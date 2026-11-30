import { signAwsPost, type SigningCredentials } from "../lib/sigv4";

/** Signs one publish request. `sign.test.ts` pins it to the sdk's output. */

export type { SigningCredentials } from "../lib/sigv4";

export interface SignedRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export function signPublish(
  host: string,
  body: string,
  region: string,
  credentials: SigningCredentials,
  now: Date = new Date(),
): SignedRequest {
  const headers = signAwsPost(
    { service: "appsync", host, path: "/event", region, body, headers: { "content-type": "application/json" } },
    credentials,
    now,
  );
  return { url: `https://${host}/event`, body, headers };
}
