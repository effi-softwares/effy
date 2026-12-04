/** @jsxImportSource @email-kit/core */
// The one-time code emails: the black panel holds the code itself, nothing else competes with it.
import type { Child, TextValue } from "@email-kit/core"

import { Foot, Gap, P, Panel } from "./kit"

export function CodeEmail(p: {
  readonly right: Child
  readonly eyebrow: Child
  readonly code: TextValue
  readonly line: Child
  readonly safe: Child
  readonly help: Child
  readonly why: Child
  readonly sender: Child
  readonly address: Child
}) {
  return (
    <>
      <Panel tone="ink" right={p.right} eyebrow={p.eyebrow} fact={p.code} code line={p.line} />
      <Gap h={28} />
      <P tone="mutedInk">{p.safe}</P>
      <Foot help={p.help} why={p.why} sender={p.sender} address={p.address} />
    </>
  )
}
