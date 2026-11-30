import Foundation
import Shared
import Amplify
import AWSCognitoAuthPlugin

/// The iOS auth bridge (013 D5). Swift implements the Kotlin `IosAuthBridge` protocol using Amplify
/// Swift (which Kotlin/Native cannot call), and `IosAuthDriver` on the Kotlin side wraps it back into
/// the common `AuthDriver` contract. Plain callbacks, so there is no `suspend`/`Flow` to produce here.
///
/// NOTE the deliberate absences mirror `AuthDriver`: there is ONLY the email-OTP flow, the PIN ticket (124) and a local
/// sign-out - NO sign-up, NO password sign-in, NO recovery, NO global sign-out (014 FR-008/FR-028).
/// Do not add them.
final class SwiftAuthBridge: NSObject, IosAuthBridge {

    // MARK: Session

    func fetchSession(forceRefresh: Bool, onResult: @escaping (BridgeSession?) -> Void) {
        Task {
            do {
                let options = AuthFetchSessionRequest.Options(forceRefresh: forceRefresh)
                let session = try await Amplify.Auth.fetchAuthSession(options: options)
                guard session.isSignedIn, let cognito = session as? AWSAuthCognitoSession else {
                    onResult(nil); return
                }
                let tokens = try cognito.getCognitoTokens().get()
                let sub = try cognito.getUserSub().get()
                onResult(BridgeSession(sub: sub, accessToken: tokens.accessToken, idToken: tokens.idToken))
            } catch {
                onResult(nil)
            }
        }
    }

    /// Whether this device holds a sign-in, from the stored credentials - answers with no signal, when
    /// `fetchSession` cannot refresh the tokens (driver backlog C3).
    func holdsSignIn(onResult: @escaping (KotlinBoolean) -> Void) {
        Task {
            let signedIn = (try? await Amplify.Auth.fetchAuthSession().isSignedIn) ?? false
            onResult(KotlinBoolean(value: signedIn))
        }
    }

    // MARK: Sign-in (the ONLY credential flow: email → code)

    func signInWithEmailOtp(email: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                // ⚠ 035 - the platform's own SIX-digit code, not Cognito's managed eight-digit
                // EMAIL_OTP (whose length is not configurable by any setting on any object).
                // ⚠ .customWithoutSRP, never .customWithSRP: the WITH_SRP variant has a recorded
                // history of completing sign-in WITHOUT presenting the challenge, and there is no
                // password on this pool for SRP to verify anyway.
                let plugin = AWSAuthSignInOptions(authFlowType: .customWithoutSRP)
                let options = AuthSignInRequest.Options(pluginOptions: plugin)
                var result = try await Amplify.Auth.signIn(username: email, options: options)
                // 124: a PIN sign-in that was given up on can leave its ticket for this person for a few seconds, and
                // then no code was emailed. A ticket is offered once, so asking again sends the code.
                if self.isTicket(result) {
                    result = try await Amplify.Auth.signIn(username: email, options: options)
                }
                onResult(mapSignIn(result))
            } catch { onResult(self.failure(error)) }
        }
    }

    // MARK: PIN sign-in on an Effy phone (124)

    /// `ticket` is the driver service's answer to a right PIN and stands in for the emailed code: thirty seconds, once.
    /// It answers done or failed, NEVER otp - if no ticket was waiting a code was emailed instead, and the PIN is asked
    /// again rather than that code.
    func signInWithTicket(username: String, ticket: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                let plugin = AWSAuthSignInOptions(authFlowType: .customWithoutSRP)
                let options = AuthSignInRequest.Options(pluginOptions: plugin)
                let first = try await Amplify.Auth.signIn(username: username, options: options)
                if case .done = first.nextStep {
                    onResult(BridgeAuthResult(outcome: "done", destination: nil, errorKind: nil)); return
                }
                guard self.isTicket(first) else {
                    onResult(BridgeAuthResult(outcome: "failed", destination: nil, errorKind: "codeExpired")); return
                }
                let answered = try await Amplify.Auth.confirmSignIn(challengeResponse: ticket)
                if case .done = answered.nextStep {
                    onResult(BridgeAuthResult(outcome: "done", destination: nil, errorKind: nil))
                } else {
                    onResult(BridgeAuthResult(outcome: "failed", destination: nil, errorKind: "codeIncorrect"))
                }
            } catch { onResult(self.failure(error)) }
        }
    }

    /// Whether Cognito is asking for a PIN's ticket rather than an emailed code.
    private func isTicket(_ result: AuthSignInResult) -> Bool {
        if case .confirmSignInWithCustomChallenge(let info) = result.nextStep { return info?["kind"] == "ticket" }
        return false
    }

    func confirmOtp(code: String, onResult: @escaping (BridgeAuthResult) -> Void) {
        Task {
            do {
                let result = try await Amplify.Auth.confirmSignIn(challengeResponse: code)
                onResult(mapSignIn(result))
            } catch { onResult(self.failure(error)) }
        }
    }

    // MARK: Sign-out (local only)

    func signOut(onResult: @escaping () -> Void) {
        Task { _ = await Amplify.Auth.signOut(); onResult() }
    }

    // MARK: Mapping

    private func mapSignIn(_ result: AuthSignInResult) -> BridgeAuthResult {
        // ⚠ THE `default` BELOW IS A SILENT-FAILURE HAZARD. Swift does not force this switch to be
        // exhaustive once a default exists, so an unhandled step compiles and surfaces as a
        // dead-end "unexpected" at runtime. Every step this app accepts is named explicitly.
        switch result.nextStep {
        case .done:
            return BridgeAuthResult(outcome: "done", destination: nil, errorKind: nil)
        // 035 - the platform's own 6-digit code.
        case .confirmSignInWithCustomChallenge(let info):
            return BridgeAuthResult(outcome: "otp", destination: info?["maskedDestination"], errorKind: nil)
        // ⚠ Kept during rollout: both flows coexist on the pool, so a revert is a one-constant
        // change above and an in-flight managed-factor session still completes.
        case .confirmSignInWithOTP(let details):
            return BridgeAuthResult(outcome: "otp", destination: destinationString(details), errorKind: nil)
        default:
            return BridgeAuthResult(outcome: "failed", destination: nil, errorKind: "unexpected")
        }
    }

    private func destinationString(_ details: AuthCodeDeliveryDetails?) -> String? {
        switch details?.destination {
        case .email(let e): return e
        case .sms(let s): return s
        default: return nil
        }
    }

    private func failure(_ error: Error) -> BridgeAuthResult {
        BridgeAuthResult(outcome: "failed", destination: nil, errorKind: errorKind(error))
    }

    /// `userNotFound` and `notAuthorized` BOTH map to invalidCredentials - never leak whether an email
    /// is a provisioned operator (FR-011).
    private func errorKind(_ error: Error) -> String {
        guard let authError = error as? CognitoAuthError else { return "unexpected" }
        switch authError {
        case .notAuthorized:
            return "invalidCredentials"
        case .service(_, _, let underlying):
            if let cognito = underlying as? AWSCognitoAuthError {
                switch cognito {
                case .userNotFound, .userNotConfirmed:
                    return "invalidCredentials"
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
