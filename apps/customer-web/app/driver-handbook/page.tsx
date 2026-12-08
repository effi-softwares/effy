import type { Metadata } from "next"
import { getDocument } from "@effy/legal-content"

import { LegalDocumentView } from "@/components/legal/LegalDocumentView"

/**
 * The driver handbook - how a driver's day works, in the driver app's words. Its words live in @effy/legal-content
 * (`driver-handbook`, a guide); this file is the route only. The driver app opens it (Account and Help › Driver handbook,
 * `https://<WEB_SITE_HOST>/driver-handbook`). Public so it opens without signing in, but kept out of search: it is for
 * Effy's drivers, not shoppers.
 */
export const metadata: Metadata = {
  title: getDocument("driver-handbook").title,
  robots: { index: false, follow: false },
}

export default function DriverHandbookPage() {
  return <LegalDocumentView slug="driver-handbook" home="page" />
}
