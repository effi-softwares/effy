"use client"

import { offeredProviders, SIGN_IN_WORDS, type SignInProvider } from "@effy/shared-types"

import { btnClass } from "@/components/storefront/actions"
import { signInSwitches } from "@/lib/config"

import { startProviderSignIn } from "../_lib/auth-actions"
import { Divider } from "./AuthKit"

/**
 * 132: "Continue with Google" and "Continue with Apple", each drawn only where this environment offers it
 * (`signInSwitches`, `offeredProviders`). The "G" keeps Google's own colours (their guidelines forbid recolouring; the
 * constitution's named exception): an asset, not a token. Apple's mark is drawn in the label's ink, as Apple asks. Kept
 * in the app so the `ui` barrel on guest routes never pulls it in.
 */
export function ProviderButtons({
  flow,
  next,
  disabled,
  onError,
}: {
  flow: "sign_in" | "sign_up"
  next: string
  disabled?: boolean
  onError: (message: string) => void
}) {
  const providers = offeredProviders(signInSwitches(), "web")
  if (providers.length === 0) return null
  const start = (p: SignInProvider) => {
    startProviderSignIn(p, next).catch(() =>
      onError(p === "google" ? SIGN_IN_WORDS.googleUnavailable : SIGN_IN_WORDS.appleUnavailable),
    )
  }
  return (
    <>
    <Divider />
    <div className="grid gap-3">
      {providers.includes("google") ? (
        <button
          type="button"
          data-testid={`google-${flow === "sign_in" ? "signin" : "signup"}`}
          disabled={disabled}
          onClick={() => start("google")}
          className={btnClass("outline", "lg", "h-11 w-full")}
        >
          <GoogleMark />
          {SIGN_IN_WORDS.continueWithGoogle}
        </button>
      ) : null}
      {providers.includes("apple") ? (
        <button
          type="button"
          data-testid={`apple-${flow === "sign_in" ? "signin" : "signup"}`}
          disabled={disabled}
          onClick={() => start("apple")}
          className={btnClass("outline", "lg", "h-11 w-full")}
        >
          <AppleMark />
          {SIGN_IN_WORDS.continueWithApple}
        </button>
      ) : null}
    </div>
    </>
  )
}

/** Apple's logo, one path, in the label's own colour (`currentColor`). */
function AppleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden focusable="false" fill="currentColor">
      <path d="M16.37 12.68c-.02-2.13 1.74-3.16 1.82-3.21-1-1.45-2.54-1.65-3.08-1.67-1.31-.13-2.56.77-3.22.77-.67 0-1.69-.75-2.78-.73-1.43.02-2.75.83-3.49 2.11-1.49 2.58-.38 6.4 1.07 8.5.71 1.02 1.55 2.17 2.66 2.13 1.07-.04 1.47-.69 2.76-.69 1.29 0 1.65.69 2.78.67 1.15-.02 1.88-1.04 2.58-2.07.81-1.19 1.15-2.34 1.17-2.4-.03-.01-2.24-.86-2.27-3.41zM14.25 6.42c.59-.71.98-1.7.88-2.69-.85.03-1.88.57-2.49 1.28-.55.63-1.03 1.64-.9 2.61.95.07 1.92-.48 2.51-1.2z" />
    </svg>
  )
}

/** Google's standard four-colour 'G': four flat paths, mirrored by `mobile-assets/drawable/ic_google_g.xml`. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}
