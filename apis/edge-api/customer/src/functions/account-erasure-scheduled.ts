// 113: hourly - erases accounts whose deletion date has passed (Settings › Clean-ups, "Account erasure").
// Wired by hand: the erased-account list, the provider (shared payments gateway), Cognito, the media bucket, the
// fingerprint key, analytics and the last email.
import type { Context } from "aws-lambda"

import { deleteMediaVersions, writeErasureLedger } from "@effy/edge-shared"
import { stripeGateway } from "@effy/edge-shared/payments"

import { sendAccountErased } from "../closure/emails"
import { analyticsDeleter } from "../erasure/analytics"
import { revokeAppleFor } from "../erasure/apple"
import { deleteCustomerSignIn } from "../erasure/cognito"
import { loadFingerprintKey } from "../erasure/fingerprint"
import { accountErasure } from "../erasure/job"

export const handler = async (_event: unknown, context?: Context): Promise<void> => {
  await accountErasure({
    deleteProviderCustomer: (id) => stripeGateway.deleteCustomer(id),
    deleteSignIn: (sub) => deleteCustomerSignIn(sub),
    revokeApple: (sub) => revokeAppleFor(sub),
    writeLedger: (entry) => writeErasureLedger(entry),
    deleteFile: (key) => deleteMediaVersions(key),
    analyticsDeleter: () => analyticsDeleter(),
    sendErased: (to, erasedOn) => sendAccountErased(to, erasedOn),
    fingerprintKey: () => loadFingerprintKey(),
    timeLeft: () => context?.getRemainingTimeInMillis() ?? Number.POSITIVE_INFINITY,
  })
}
