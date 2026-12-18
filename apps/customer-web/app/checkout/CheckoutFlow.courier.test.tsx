import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { COVERAGE_REFUSAL_SENTENCE, DELIVERY_DAY_WORDS, formatDeliveryDay, type AddressDTO, type DeliveryQuoteDTO } from "@effy/shared-types"

import { capture } from "@/lib/telemetry"

import { addToCart, resetCart } from "@/lib/cart-store"
import { CheckoutFlow, DELIVERY_TYPE_CHANGED_MESSAGE } from "./CheckoutFlow"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/stripe", () => ({
  getStripe: () => Promise.resolve(null),
  paymentElementsOptions: (clientSecret: string) => ({ clientSecret }),
}))
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock("./PaymentStep", () => ({ PaymentStep: () => <div>Payment step</div> }))
vi.mock("@effy/design-system/hooks/use-mobile", () => ({ useIsMobile: () => false }))
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))

/**
 * 133: who delivers is decided from the address and the checkout shows exactly that - an Effy order's day (kept, or a
 * later one chosen), or a courier order to accept - and nothing chosen for one address survives a change to another.
 *
 * The harness answers the quote per address, because that is the whole point: the same page must
 * become a different delivery section the moment the address under it changes.
 */
const address = (id: string, recipientName: string, postalCode: string, isDefault = false): AddressDTO => ({
  id, label: null, recipientName, phone: "0412 345 678", line1: "1 Test St", line2: null, city: "Somewhere", region: "VIC", postalCode, country: "AU", isDefault,
})
const HOME = address("home", "Pat", "3121", true)
const FAR = address("far", "Sam", "7000")
const NOWHERE = address("nowhere", "Lee", "7255")

const far = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()
// Days on Effy's clock (Melbourne), as the server would send them.
const melbourne = (n: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date(Date.now() + n * 86_400_000))
const fee = (amount: string) => ({ lines: [{ kind: "delivery" as const, amount }], totalAmount: amount })

const base = { expiresAt: far(1) }
const NEXT = melbourne(2)
const LATER = melbourne(4)
const EFFY: DeliveryQuoteDTO = {
  ...base, postcode: "3121", serviced: true, coverage: "effy",
  effy: { nextDay: NEXT, cutoffAt: null, choosableDays: [NEXT, melbourne(3), LATER], fee: fee("6.00") },
}
const COURIER: DeliveryQuoteDTO = {
  ...base, postcode: "7000", serviced: true, coverage: "courier",
  courier: { estimate: "usually 3-5 business days", fee: { lines: [{ kind: "courier", amount: "9.00" }], totalAmount: "9.00" } },
}
const NONE: DeliveryQuoteDTO = { ...base, postcode: "7255", serviced: false, coverage: "none", refusal: "address_not_covered" }

function jsonRes(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response
}

let quoteFor: Record<string, DeliveryQuoteDTO>
let quoted: string[]
let intentBodies: Array<Record<string, unknown>>
let intentReplies: Array<() => Response>
const ACCEPTED = () =>
  jsonRes({ orderId: "o1", orderNumber: "E-1", clientSecret: "cs", publishableKey: "pk", grandTotalAmount: "19.00", currency: "AUD", delivery: { type: "courier", date: null, courierEstimate: "usually 3-5 business days" } })

beforeEach(() => {
  quoteFor = { home: EFFY, far: COURIER, nowhere: NONE }
  quoted = []
  intentBodies = []
  intentReplies = [ACCEPTED]
  // A cart line is a size (variant); seeded through the store, never its storage key.
  resetCart()
  addToCart({ variantId: "v1", productId: "p1", name: "Milk", imageUrl: null, unitPriceAmount: "10.00", currency: "AUD", quantity: 1, packageKey: "pkg_a" })
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url)
      const body = JSON.parse((init?.body as string) ?? "{}") as Record<string, unknown>
      if (u.endsWith("/api/checkout/quote")) {
        quoted.push(body.addressId as string)
        return jsonRes(quoteFor[body.addressId as string])
      }
      if (u.endsWith("/api/checkout/intent")) {
        intentBodies.push(body)
        return (intentReplies[Math.min(intentBodies.length - 1, intentReplies.length - 1)] ?? ACCEPTED)()
      }
      return jsonRes({}, false, 500)
    }),
  )
})

afterEach(() => {
  window.localStorage.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

const payButton = () => screen.getByRole("button", { name: /continue to payment/i })
async function switchTo(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(screen.getByRole("button", { name: /change/i }))
  await user.click(screen.getByRole("radio", { name }))
}
async function chooseLater(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: DELIVERY_DAY_WORDS.chooseAnother }))
  await user.click(screen.getByRole("radio", { name: formatDeliveryDay(LATER) }))
}

describe("133 US5 - a courier delivers: the estimate, the fee, and accepting it", () => {
  it("says the estimate as an estimate, never a day, and waits for the shopper to accept", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[{ ...FAR, isDefault: true }]} />)
    const section = await screen.findByTestId("courier-delivery")
    expect(within(section).getByRole("heading", { name: "Courier delivery" })).toBeInTheDocument()
    expect(section).toHaveTextContent("Courier delivery - usually 3-5 business days")
    expect(section).toHaveTextContent("$9.00")
    expect(section.textContent).not.toMatch(/arrives|today|tomorrow|window/i)
    expect(payButton()).toBeDisabled()
    await user.click(within(section).getByRole("checkbox", { name: DELIVERY_DAY_WORDS.acceptCourier }))
    await waitFor(() => expect(payButton()).toBeEnabled())
  })

  it("sends the type it showed, the acceptance and the total it showed - and no day", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[{ ...FAR, isDefault: true }]} />)
    await user.click(await screen.findByRole("checkbox", { name: DELIVERY_DAY_WORDS.acceptCourier }))
    await user.click(payButton())
    await waitFor(() => expect(intentBodies).toHaveLength(1))
    expect(intentBodies[0]).toMatchObject({ addressId: "far", deliveryType: "courier", courierAccepted: true, shownDeliveryAmount: "9.00" })
    expect(intentBodies[0]).not.toHaveProperty("deliveryDate")
    expect(await screen.findByText("Payment step")).toBeInTheDocument()
    expect(capture).toHaveBeenCalledWith({ name: "checkout_delivery_type_shown", props: { type: "courier" } })
  })
})

describe("133 US1/US2 - Effy delivers: the next day, or a later one", () => {
  it("starts on the next delivery day, ready to pay, and sends it as kept", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    const step = await screen.findByTestId("delivery-day-step")
    expect(within(step).getByRole("heading", { name: "Delivered by Effy" })).toBeInTheDocument()
    expect(within(step).getByTestId("arrives-line")).toHaveTextContent(`Arrives ${formatDeliveryDay(NEXT)}`)
    await waitFor(() => expect(payButton()).toBeEnabled())
    await user.click(payButton())
    await waitFor(() => expect(intentBodies).toHaveLength(1))
    expect(intentBodies[0]).toMatchObject({ deliveryType: "effy", deliveryDate: NEXT, deliveryChoice: "next", shownDeliveryAmount: "6.00" })
    expect(capture).toHaveBeenCalledWith({ name: "checkout_delivery_day_chosen", props: { choice: "next", daysAhead: 0 } })
  })

  it("lets the shopper choose a later day from the days offered, for the same fee", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    await chooseLater(user)
    expect(screen.getByTestId("arrives-line")).toHaveTextContent(`Arrives ${formatDeliveryDay(LATER)}`)
    await user.click(payButton())
    await waitFor(() => expect(intentBodies).toHaveLength(1))
    expect(intentBodies[0]).toMatchObject({ deliveryDate: LATER, deliveryChoice: "chosen", shownDeliveryAmount: "6.00" })
    expect(capture).toHaveBeenCalledWith({ name: "checkout_delivery_day_chosen", props: { choice: "chosen", daysAhead: 2 } })
  })
})

describe("changing the address re-decides everything", () => {
  it("Effy → courier → Effy: the chosen day is gone, the fee follows the address, acceptance starts again", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[HOME, FAR]} />)
    await chooseLater(user)

    await switchTo(user, /Sam/)
    const section = await screen.findByTestId("courier-delivery")
    expect(section).toHaveTextContent("$9.00")
    expect(payButton()).toBeDisabled()

    await switchTo(user, /Pat/)
    expect(await screen.findByTestId("arrives-line")).toHaveTextContent(`Arrives ${formatDeliveryDay(NEXT)}`)
    expect(quoted).toEqual(["home", "far", "home"])
  })

  it("an address nobody reaches: the one refusal sentence, no delivery section, and no way to pay", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[{ ...FAR, isDefault: true }, NOWHERE]} />)
    await screen.findByTestId("courier-delivery")
    await switchTo(user, /Lee/)
    expect(await screen.findByTestId("checkout-coverage-refusal")).toHaveTextContent(COVERAGE_REFUSAL_SENTENCE)
    expect(screen.queryByRole("region", { name: "Delivery" })).not.toBeInTheDocument()
    expect(payButton()).toBeDisabled()
    expect(intentBodies).toHaveLength(0)
  })

  it("no delivery day open: its own sentence, and no way to pay", async () => {
    quoteFor.home = { ...NONE, postcode: "3121", refusal: "no_delivery_day" }
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    expect(await screen.findByTestId("checkout-coverage-refusal")).toHaveTextContent(DELIVERY_DAY_WORDS.noDeliveryDay)
    expect(payButton()).toBeDisabled()
    expect(capture).toHaveBeenCalledWith({ name: "checkout_refused", props: { reason: "no_delivery_day" } })
  })
})

describe("133 - the server refuses over delivery: nothing is charged", () => {
  it("who delivers changed: told plainly, the step re-drawn from a fresh quote, and accepting it buys what is shown", async () => {
    const user = userEvent.setup()
    intentReplies = [() => jsonRes({ error: "refused", code: "delivery_type_changed" }, false, 409), ACCEPTED]
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    await waitFor(() => expect(payButton()).toBeEnabled())
    quoteFor.home = { ...COURIER, postcode: "3121" }
    await user.click(payButton())

    expect(await screen.findByText(DELIVERY_TYPE_CHANGED_MESSAGE)).toBeInTheDocument()
    expect(await screen.findByTestId("courier-delivery")).toBeInTheDocument()
    expect(screen.queryByText("Payment step")).not.toBeInTheDocument()
    expect(capture).toHaveBeenCalledWith({ name: "checkout_refused", props: { reason: "delivery_type_changed" } })

    await user.click(screen.getByRole("checkbox", { name: DELIVERY_DAY_WORDS.acceptCourier }))
    await user.click(payButton())
    await waitFor(() => expect(intentBodies).toHaveLength(2))
    expect(intentBodies[1]).toMatchObject({ deliveryType: "courier", courierAccepted: true, shownDeliveryAmount: "9.00" })
    expect(await screen.findByText("Payment step")).toBeInTheDocument()
  })

  it("the day filled: told, shown the fresh days with the chooser open, and the full day is gone (US3)", async () => {
    const user = userEvent.setup()
    const fresh: DeliveryQuoteDTO = { ...EFFY, effy: { ...EFFY.effy!, choosableDays: [NEXT, melbourne(3)] } }
    intentReplies = [() => jsonRes({ code: "day_full", quote: fresh }, false, 409), ACCEPTED]
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    await chooseLater(user)
    await user.click(payButton())

    expect(await screen.findByText(DELIVERY_DAY_WORDS.dayFull)).toBeInTheDocument()
    expect(screen.getByTestId("day-chooser")).toBeInTheDocument()
    expect(screen.queryByRole("radio", { name: formatDeliveryDay(LATER) })).toBeNull()
    expect(screen.getByTestId("arrives-line")).toHaveTextContent(`Arrives ${formatDeliveryDay(NEXT)}`)
    expect(capture).toHaveBeenCalledWith({ name: "checkout_refused", props: { reason: "day_full" } })
  })

  it("the day changed (the cut-off passed): told, and the order is for the fresh next day", async () => {
    const user = userEvent.setup()
    const fresh: DeliveryQuoteDTO = { ...EFFY, effy: { ...EFFY.effy!, nextDay: melbourne(3), choosableDays: [melbourne(3), LATER] } }
    intentReplies = [() => jsonRes({ code: "delivery_day_changed", quote: fresh }, false, 409), ACCEPTED]
    render(<CheckoutFlow initialAddresses={[HOME]} />)
    await waitFor(() => expect(payButton()).toBeEnabled())
    await user.click(payButton())
    expect(await screen.findByText(DELIVERY_DAY_WORDS.dayChanged)).toBeInTheDocument()
    expect(screen.getByTestId("arrives-line")).toHaveTextContent(`Arrives ${formatDeliveryDay(melbourne(3))}`)
    await user.click(payButton())
    await waitFor(() => expect(intentBodies).toHaveLength(2))
    expect(intentBodies[1]).toMatchObject({ deliveryDate: melbourne(3), deliveryChoice: "next" })
  })
})
