// Signing in exactly as the two apps do, for `make review-ready` and `make review-check`: a review customer with its
// password through choice-based sign-in (the customer app's password route), a review driver with its code through the
// platform's custom challenge (the driver app's code screen). Then the calls the apps make, with the token each sends:
// the customer app its ID token, the driver app its access token.
import { generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";

import {
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { canonicalString } from "@effy/edge-shared/phones";

const cognito = new CognitoIdentityProviderClient({});

export interface Tokens {
  idToken: string;
  accessToken: string;
}

export function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** Customer: email + password. Throws with Cognito's own words when refused. */
export async function signInCustomer(email: string, password: string): Promise<Tokens> {
  const out = await cognito.send(
    new InitiateAuthCommand({
      AuthFlow: "USER_AUTH",
      ClientId: required("CUSTOMER_APP_CLIENT_ID"),
      AuthParameters: { USERNAME: email, PASSWORD: password, PREFERRED_CHALLENGE: "PASSWORD" },
    }),
  );
  const r = out.AuthenticationResult;
  if (!r?.IdToken || !r.AccessToken) throw new Error(`sign-in asked for ${out.ChallengeName ?? "something else"} instead of signing in`);
  return { idToken: r.IdToken, accessToken: r.AccessToken };
}

/** Driver: email, then the six-digit code on the code screen. No email is sent to a review driver. */
export async function signInDriver(email: string, code: string): Promise<Tokens> {
  const clientId = required("DRIVER_APP_CLIENT_ID");
  const start = await cognito.send(new InitiateAuthCommand({ AuthFlow: "CUSTOM_AUTH", ClientId: clientId, AuthParameters: { USERNAME: email } }));
  if (start.ChallengeName !== "CUSTOM_CHALLENGE" || !start.Session) throw new Error(`sign-in did not ask for a code (${start.ChallengeName ?? "none"})`);
  const answer = await cognito.send(
    new RespondToAuthChallengeCommand({
      ClientId: clientId,
      ChallengeName: "CUSTOM_CHALLENGE",
      Session: start.Session,
      ChallengeResponses: { USERNAME: email, ANSWER: code },
    }),
  );
  const r = answer.AuthenticationResult;
  if (!r?.IdToken || !r.AccessToken) throw new Error("the code was refused");
  return { idToken: r.IdToken, accessToken: r.AccessToken };
}

/** A GET on the shared gateway, as the app sends it. */
export async function api<T>(path: string, token: string): Promise<{ status: number; body: T }> {
  const base = required("EDGE_API_URL").replace(/\/$/, "");
  const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON: kept as text for the message
  }
  return { status: res.status, body: body as T };
}

/**
 * 129 A: a phone as the driver app is one - a P-256 key made here, every request signed over the canonical string
 * (`canonicalString`, pinned to the app's `PhoneSigner.kt`). Unregistered it signs as "new"; registered, as its id.
 */
export class TestPhone {
  private readonly privateKey: KeyObject;
  readonly publicKeyDer: Buffer;
  id = "new";

  constructor() {
    const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    this.privateKey = pair.privateKey;
    this.publicKeyDer = pair.publicKey.export({ format: "der", type: "spki" }) as Buffer;
  }

  async request<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; body: T }> {
    const base = required("EDGE_API_URL").replace(/\/$/, "");
    const text = body === undefined ? "" : JSON.stringify(body);
    const time = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(18).toString("base64url");
    const signature = sign("sha256", Buffer.from(canonicalString({ method, path, body: text }, time, nonce), "utf8"), { key: this.privateKey, dsaEncoding: "der" });
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        accept: "application/json",
        ...(text ? { "content-type": "application/json" } : {}),
        "x-effy-phone": this.id,
        "x-effy-time": time,
        "x-effy-nonce": nonce,
        "x-effy-signature": signature.toString("base64"),
      },
      body: text || undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const raw = await res.text();
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // kept as text
    }
    return { status: res.status, body: parsed as T };
  }

  /** "Set up as an Effy phone" with `code`, as the app sends it. */
  async register(code: string): Promise<{ status: number; body: { phoneId?: string; name?: string } }> {
    const r = await this.request<{ phoneId?: string; name?: string }>("POST", "/driver/v1/phone/register", {
      code,
      publicKey: this.publicKeyDer.toString("base64"),
      platform: "ios",
      model: "review-check",
      appVersion: "review-check",
    });
    if (r.status === 201 && r.body.phoneId) this.id = r.body.phoneId;
    return r;
  }
}
