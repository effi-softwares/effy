import Foundation
import UIKit
import Shared
import Amplify
import AWSCognitoAuthPlugin

/// The iOS auth bridge (013 D5). Swift implements the Kotlin `IosAuthBridge` protocol using Amplify
/// Swift (which Kotlin/Native cannot call), and `IosAuthDriver` on the Kotlin side wraps it back into
/// the common `AuthDriver` contract. Plain callbacks, so there is no `suspend`/`Flow` to produce here.
///
/// NOTE the deliberate absences mirror `AuthDriver`: there is NO password-write and NO global-sign-out
/// method - those go to the backend (FR-024). Do not add them.
final class SwiftAuthBridge: NSObject, IosAuthBridge {

    // MARK: Session

    /// ⚠ THIS RECONCILES; it does not merely read.
    ///
    /// A session Cognito has refused - an expired or revoked refresh token, or a Keychain entry that
    /// outlived the install that made it, which on iOS happens because **the Keychain survives deleting
    /// the app** - is signed OUT and reported `ended`. Left in place, Amplify would hold a signed-in user
    /// while the app showed a guest, and every `signIn` would fail with *"There is already a user in
    /// signedIn state"*.
    ///
    /// ⚠ BUT ONLY A REFUSAL. `isSignedIn` stays true with no tokens for a refresh that merely could not
    /// reach Cognito too, and signing out then would revoke a good session because of a network blip.
    /// Everything else is `unavailable` and the session is kept.
    ///
    /// `signInRecoveringFromStaleSession` remains the second line of defence for a sign-out that failed.
    func fetchSession(forceRefresh: Bool, onResult: @escaping (BridgeSessionResult) -> Void) {
        Task {
            do {
                let options = AuthFetchSessionRequest.Options(forceRefresh: forceRefresh)
                let session = try await Amplify.Auth.fetchAuthSession(options: options)
                guard session.isSignedIn else {
                    onResult(BridgeSessionResult(outcome: "signedOut", session: nil)); return
                }
                guard let cognito = session as? AWSAuthCognitoSession else {
                    onResult(BridgeSessionResult(outcome: "unavailable", session: nil)); return
                }
                let tokens = try cognito.getCognitoTokens().get()
                let sub = try cognito.getUserSub().get()
                let bridged = BridgeSession(sub: sub, idToken: tokens.idToken, accessToken: tokens.accessToken)
                onResult(BridgeSessionResult(outcome: "session", session: bridged))
            } catch {
                guard self.cognitoRefusedSession(error) else {
                    onResult(BridgeSessionResult(outcome: "unavailable", session: nil)); return
                }
                _ = await Amplify.Auth.signOut()
                onResult(BridgeSessionResult(outcome: "ended", session: nil))
            }
        }
    }

    /// Amplify turns Cognito's `NotAuthorizedException` on a refresh into `sessionExpired`
    /// (`InformSessionError`); a network failure stays `service`. An unrecognised error is not a refusal.
    private func cognitoRefusedSession(_ error: Error) -> Bool {
        guard let authError = error as? CognitoAuthError else { return false }
        switch authError {
        case .sessionExpired, .notAuthorized, .signedOut:
            return true
        default:
            return false
        }
    }

    /// Run a sign-in, and if Amplify refuses because a user is already signed in, clear that user and
    /// try once more.
    ///
    /// This is Amplify's own documented recovery ("SignOut the user first before calling signIn"), and
    /// it is applied at the driver rather than in a use case on purpose: a stale SDK session is an SDK
    /// concern. The closed `AuthError` set (FR-016) has no member for it and should not grow one - the
    /// domain has no decision to make here, and the customer certainly does not.
    ///
    /// ⚠ Retried EXACTLY once. If the second attempt fails it is reported, so a genuine
    /// invalid-state bug surfaces instead of spinning.
    private func signInRecoveringFromStaleSession(
        _ attempt: @escaping () async throws -> AuthSignInResult
    ) async -> BridgeAuthResult {
        do {
            return mapSignIn(try await attempt())
        } catch let error as CognitoAuthError {
            guard case .invalidState = error else { return failure(error) }
            _ = await Amplify.Auth.signOut()
            do { return mapSignIn(try await attempt()) } catch { return failure(error) }
        } catch {
            return failure(error)
        }
    }

    // MARK: Registration

    func signUpPasswordless(email: String,
                            onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                // password: nil - Cognito creates a genuinely passwordless user (D7).
                let result = try await Amplify.Auth.signUp(username: email, password: nil,
                                                           options: signUpOptions(email))
                onResult(mapSignUp(result, email: email))
            } catch { onResult(self.failure(error)) }
        }
    }

    func confirmSignUp(email: String, code: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                let result = try await Amplify.Auth.confirmSignUp(for: email, confirmationCode: code)
                if result.isSignUpComplete {
                    let signIn = try await Amplify.Auth.autoSignIn()
                    onResult(mapSignIn(signIn))
                } else {
                    onResult(BridgeAuthResult(outcome: "failed", destination: nil, email: nil, errorKind: "unexpected"))
                }
            } catch { onResult(self.failure(error)) }
        }
    }

    // MARK: Sign-in

    func signInWithPassword(email: String, password: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            onResult(await signInRecoveringFromStaleSession {
                let plugin = AWSAuthSignInOptions(authFlowType: .userSRP)
                let options = AuthSignInRequest.Options(pluginOptions: plugin)
                return try await Amplify.Auth.signIn(username: email, password: password, options: options)
            })
        }
    }

    func signInWithEmailOtp(email: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            onResult(await signInRecoveringFromStaleSession {
                // ⚠ 035 - the platform's own SIX-digit code, not Cognito's managed eight-digit
                // EMAIL_OTP (whose length is not configurable by any setting on any object).
                // ⚠ .customWithoutSRP, never .customWithSRP: the WITH_SRP variant has a recorded
                // history of completing sign-in WITHOUT presenting the challenge.
                // ⚠ CODE ROUTE ONLY - the password route keeps .userSRP.
                let plugin = AWSAuthSignInOptions(authFlowType: .customWithoutSRP)
                let options = AuthSignInRequest.Options(pluginOptions: plugin)
                return try await Amplify.Auth.signIn(username: email, options: options)
            })
        }
    }

    func confirmOtp(code: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                let result = try await Amplify.Auth.confirmSignIn(challengeResponse: code)
                onResult(mapSignIn(result))
            } catch { onResult(self.failure(error)) }
        }
    }

    // MARK: Google / Apple (132)

    /// Google or Apple through the customer pool's hosted domain, in an `ASWebAuthenticationSession` (Amplify's web UI).
    /// A PRIVATE session: no cookies are shared with Safari, iOS asks no "wants to use … to sign in" question, and
    /// signing out needs no browser (Amplify opens one to sign a shared session out).
    ///
    /// The first sign-in that LINKS a provider into an existing account is reported to fail once while still making the
    /// link (aws-amplify#11565; the website and Android retry the same way), so that one failure is retried once. A user
    /// Amplify still holds is cleared first, as on every other route.
    func signInWithWebUI(provider: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task { @MainActor in
            guard let anchor = Self.keyWindow() else {
                onResult(BridgeAuthResult(outcome: "failed", destination: nil, email: nil, errorKind: "unavailable")); return
            }
            let idp: CognitoAuthProvider = provider == "apple" ? .apple : .google
            let options = AuthWebUISignInRequest.Options(pluginOptions: AWSAuthWebUISignInOptions(preferPrivateSession: true))
            let attempt = { try await Amplify.Auth.signInWithWebUI(for: idp, presentationAnchor: anchor, options: options) }
            do {
                onResult(self.mapSignIn(try await attempt()))
            } catch let error as CognitoAuthError where self.isInvalidState(error) || self.isFirstLinkFailure(error) {
                if self.isInvalidState(error) { _ = await Amplify.Auth.signOut() }
                do { onResult(self.mapSignIn(try await attempt())) } catch { onResult(self.webFailure(error)) }
            } catch {
                onResult(self.webFailure(error))
            }
        }
    }

    @MainActor private static func keyWindow() -> UIWindow? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first { $0.isKeyWindow }
    }

    private func isInvalidState(_ error: CognitoAuthError) -> Bool {
        if case .invalidState = error { return true }
        return false
    }

    /// Cognito's words for the first federated sign-in after a link ("Already found an entry for username …").
    private func isFirstLinkFailure(_ error: Error) -> Bool {
        describe(error).localizedCaseInsensitiveContains("Already found an entry")
    }

    /// Closing the sheet is `cancelled` (nothing is said). The linking trigger's refusal ("…has not verified ownership
    /// of the email address…", `account-linking.ts`) arrives as the redirect's `error_description`.
    private func webFailure(_ error: Error) -> BridgeAuthResult {
        let kind: String
        if case .service(_, _, let underlying)? = error as? CognitoAuthError,
           let cognito = underlying as? AWSCognitoAuthError, case .userCancelled = cognito {
            kind = "cancelled"
        } else if describe(error).localizedCaseInsensitiveContains("not verified") {
            kind = "unverified"
        } else {
            kind = "unavailable"
        }
        return BridgeAuthResult(outcome: "failed", destination: nil, email: nil, errorKind: kind)
    }

    private func describe(_ error: Error) -> String {
        if let amplify = error as? CognitoAuthError {
            return "\(amplify.errorDescription) \(amplify.recoverySuggestion) \(String(describing: amplify.underlyingError))"
        }
        return String(describing: error)
    }

    /// Send the sign-UP confirmation code again (036 FR-007).
    ///
    /// ⚠ Cognito's MANAGED resend - a real API, unlike the sign-in code, which has none and must be
    /// re-initiated from scratch (see `AuthDriver.resendSignInCode`).
    func resendSignUpCode(email: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                let details = try await Amplify.Auth.resendSignUpCode(for: email)
                // ⚠ `destinationString`, not `.description`: `destination` is a `DeliveryDestination`
                // ENUM, and its synthesized description would put "email(\"s***@e***.com\")" on screen.
                // ⚠ And the outcome is `signupConfirm` - the vocabulary `IosAuthDriver.mapResult`
                // actually switches on. An invented string falls through to `Unexpected`, which is a
                // dead end that compiles perfectly.
                onResult(BridgeAuthResult(outcome: "signupConfirm",
                                          destination: self.destinationString(details),
                                          email: email, errorKind: nil))
            } catch { onResult(self.failure(error)) }
        }
    }

    // MARK: Recovery / sign-out

    func startPasswordReset(email: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                _ = try await Amplify.Auth.resetPassword(for: email)
                onResult(BridgeAuthResult(outcome: "otp", destination: email, email: email, errorKind: nil))
            } catch { onResult(self.failure(error)) }
        }
    }

    func signOut(onResult: @escaping () -> Void) {
        Task { _ = await Amplify.Auth.signOut(); onResult() }
    }

    // MARK: Mapping

    /// ⚠ 036 FR-032 - the NAME attributes are gone. They are optional on the pool (no `schema {}`
    /// block), so registration is unaffected; the name is written after the account exists.
    private func signUpOptions(_ email: String) -> AuthSignUpRequest.Options {
        AuthSignUpRequest.Options(userAttributes: [AuthUserAttribute(.email, value: email)])
    }

    private func mapSignIn(_ result: AuthSignInResult) -> BridgeAuthResult {
        // ⚠ THE `default` BELOW IS A SILENT-FAILURE HAZARD. Swift does not force this switch to be
        // exhaustive once a default exists, so an unhandled step compiles and surfaces as a
        // dead-end "unexpected" at runtime. Every step this app accepts is named explicitly.
        switch result.nextStep {
        case .done:
            return BridgeAuthResult(outcome: "done", destination: nil, email: nil, errorKind: nil)
        // 035 - the platform's own 6-digit code.
        case .confirmSignInWithCustomChallenge(let info):
            return BridgeAuthResult(outcome: "otp", destination: info?["maskedDestination"], email: nil, errorKind: nil)
        // ⚠ Kept during rollout: both flows coexist on the pool, so a revert is a one-constant
        // change above and an in-flight managed-factor session still completes.
        case .confirmSignInWithOTP(let details):
            return BridgeAuthResult(outcome: "otp", destination: destinationString(details), email: nil, errorKind: nil)
        // An account whose sign-up code was never confirmed: the one email step sends a fresh sign-up code.
        case .confirmSignUp:
            return BridgeAuthResult(outcome: "signupConfirm", destination: nil, email: nil, errorKind: nil)
        default:
            return BridgeAuthResult(outcome: "failed", destination: nil, email: nil, errorKind: "unexpected")
        }
    }

    private func mapSignUp(_ result: AuthSignUpResult, email: String) -> BridgeAuthResult {
        if result.isSignUpComplete {
            return BridgeAuthResult(outcome: "done", destination: nil, email: email, errorKind: nil)
        }
        // Any not-complete step here means "confirm the emailed code".
        return BridgeAuthResult(outcome: "signupConfirm", destination: nil, email: email, errorKind: nil)
    }

    private func destinationString(_ details: AuthCodeDeliveryDetails?) -> String? {
        switch details?.destination {
        case .email(let e): return e
        case .sms(let s): return s
        default: return nil
        }
    }

    private func failure(_ error: Error) -> BridgeAuthResult {
        BridgeAuthResult(outcome: "failed", destination: nil, email: nil, errorKind: errorKind(error))
    }

    /// `userNotFound` and `notAuthorized` BOTH map to invalidCredentials - never leak whether an email
    /// is registered (FR-016).
    private func errorKind(_ error: Error) -> String {
        guard let authError = error as? CognitoAuthError else { return "unexpected" }
        switch authError {
        case .notAuthorized:
            return "invalidCredentials"
        case .service(_, _, let underlying):
            if let cognito = underlying as? AWSCognitoAuthError {
                switch cognito {
                case .userNotFound:
                    return "invalidCredentials"
                // Never shown: they steer the one email step (sign-in code instead, or a fresh sign-up code).
                case .usernameExists:
                    return "accountExists"
                case .userNotConfirmed:
                    return "notConfirmed"
                case .codeMismatch:
                    return "codeIncorrect"
                case .codeExpired:
                    return "codeExpired"
                case .limitExceeded, .requestLimitExceeded:
                    return "rateLimited"
                default:
                    return "unexpected"
                }
            }
            return "unexpected"
        default:
            return "unexpected"
        }
    }
}
