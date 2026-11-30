import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ADDRESS_PHONE_WORDS, type AddressDTO } from "@effy/shared-types"

import { addToCart, resetCart } from "@/lib/cart-store"
import { CheckoutFlow } from "./CheckoutFlow"

// Never reach the real Stripe SDK; pin the responsive form to Dialog; silence telemetry.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/stripe", () => ({
  getStripe: () => Promise.resolve(null),
  // The flow now asks lib/stripe for the Elements options (which carry the generated appearance),
  // so a mock that omits it makes the paying step throw rather than render.
  paymentElementsOptions: (clientSecret: string) => ({ clientSecret }),
}))
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
// The paying step is out of scope here - stub the Stripe form so placement succeeds without the SDK.
// PaymentForm is gone - the payment step is PaymentStep, and it carries no order content.
vi.mock("./PaymentStep", () => ({ PaymentStep: () => <div>Payment step</div> }))
vi.mock("@effy/design-system/hooks/use-mobile", () => ({ useIsMobile: () => false }))
vi.mock("@/lib/telemetry", () => ({ capture: vi.fn() }))

function addr(over: Partial<AddressDTO> = {}): AddressDTO {
  return {
    id: "a1",
    label: null,
    recipientName: "Pat",
    phone: "0412 345 678",
    line1: "1 Test St",
    line2: null,
    city: "Melbourne",
    region: "VIC",
    postalCode: "3000",
    country: "AU",
    isDefault: true,
    ...over,
  }
}

function jsonRes(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body } as Response
}

// Capture the request bodies the flow sends to the server.
let intentBodies: Array<Record<string, unknown>>
let addressWrites: number

beforeEach(() => {
  intentBodies = []
  addressWrites = 0
  // A cart line is a size (variant); seeded through the store, never its storage key.
  resetCart()
  addToCart({ variantId: "v1", productId: "p1", name: "Sourdough loaf", imageUrl: null, unitPriceAmount: "10.00", currency: "AUD", quantity: 1, packageKey: "pkg_a1b2" })

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init?: RequestInit) => {
      const u = String(url)
      const body = init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {}
      if (u.endsWith("/api/cart")) return jsonRes({}, false, 500)
      if (u.endsWith("/api/addresses")) {
        addressWrites += 1
        return jsonRes(addr({ id: "new1", recipientName: "New Person", isDefault: false }))
      }
      if (u.endsWith("/api/checkout/quote")) {
        // Serviced, $5 delivery. A courier quote on purpose: one fee and nothing to choose, so
        // these tests go straight to paying - they are not about picking a delivery window.
        return jsonRes({
          postcode: "3000",
          serviced: true,
          coverage: "courier",
          expiresAt: "2026-08-22T12:00:00+10:00",
          courier: { estimate: "2–4 business days", reason: "out_of_coverage", fee: { lines: [{ kind: "delivery", amount: "5.00" }], totalAmount: "5.00" } },
        })
      }
      if (u.endsWith("/api/checkout/intent")) {
        intentBodies.push(body)
        return jsonRes({ orderId: "o1", orderNumber: "E-1", clientSecret: "cs", publishableKey: "pk", grandTotalAmount: "15.00", currency: "AUD" })
      }
      return jsonRes({})
    }),
  )
})

afterEach(() => {
  window.localStorage.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

/** Places the order (the intent request). */
async function placeOrder(user: ReturnType<typeof userEvent.setup>) {
  // The pay button gates on a serviced delivery quote, fetched async when the address is set.
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /continue to payment/i })).toBeEnabled(),
  )
  await user.click(screen.getByRole("button", { name: /continue to payment/i }))
}

describe("CheckoutFlow shipping (US1/US2)", () => {
  it("blocks pay with no saved address and prompts to add one (FR-007)", () => {
    render(<CheckoutFlow initialAddresses={[]} />)
    expect(screen.getByText(/add an address to continue/i)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /continue to payment/i })).toBeDisabled()
  })

  it("pre-selects the default and lets you pay once the address is serviced (SC-001)", async () => {
    render(<CheckoutFlow initialAddresses={[addr()]} />)
    expect(screen.getByText("Pat")).toBeInTheDocument()
    // Pay enables only after the delivery quote confirms the address is serviced.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /continue to payment/i })).toBeEnabled(),
    )
  })

  it("an address with no phone blocks pay until the phone is added, then pays to that address", async () => {
    const user = userEvent.setup()
    // The address book's PATCH answers with the phone added; everything else is the suite's mock.
    const base = globalThis.fetch as unknown as (url: string | URL, init?: RequestInit) => Promise<Response>
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init?: RequestInit) =>
      String(url).endsWith("/api/addresses/a1") && init?.method === "PATCH" ? jsonRes(addr({ phone: "0412 345 678" })) : base(url, init),
    ))
    render(<CheckoutFlow initialAddresses={[addr({ phone: null })]} />)

    expect(screen.getByText(ADDRESS_PHONE_WORDS.needed)).toBeInTheDocument()
    // The quote comes back serviced, and pay still waits for the phone.
    await waitFor(() => expect(screen.getByText(/2–4 business days/)).toBeInTheDocument())
    expect(screen.getByRole("button", { name: /continue to payment/i })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: ADDRESS_PHONE_WORDS.add }))
    await user.type(screen.getByLabelText("Phone"), "0412 345 678")
    await user.click(screen.getByRole("button", { name: /save address/i }))

    await waitFor(() => expect(screen.queryByText(ADDRESS_PHONE_WORDS.needed)).not.toBeInTheDocument())
    await placeOrder(user)
    expect(intentBodies.at(-1)).toMatchObject({ addressId: "a1" })
  })

  it("switching the shipping address never changes the saved default (FR-006)", async () => {
    const user = userEvent.setup()
    render(
      <CheckoutFlow
        initialAddresses={[addr(), addr({ id: "a2", recipientName: "Sam", isDefault: false })]}
      />,
    )

    await user.click(screen.getByRole("button", { name: /change/i }))
    await user.click(screen.getByRole("radio", { name: /Sam/ }))
    await placeOrder(user)

    // The quote and the intent both key off the newly chosen shipping address.
    expect(intentBodies.at(-1)).toMatchObject({ addressId: "a2" })
    // A per-order switch never writes the address book (no set-default).
    expect(addressWrites).toBe(0)
  })
})

describe("CheckoutFlow billing (US4)", () => {
  it("default ON → the intent carries no billingAddressId (billing = shipping, stores NULL)", async () => {
    const user = userEvent.setup()
    render(<CheckoutFlow initialAddresses={[addr()]} />)

    await placeOrder(user)

    expect(intentBodies.at(-1)).toMatchObject({ addressId: "a1" })
    expect(intentBodies.at(-1)).not.toHaveProperty("billingAddressId")
  })

  it("diverged billing → the intent carries the chosen billingAddressId", async () => {
    const user = userEvent.setup()
    render(
      <CheckoutFlow
        initialAddresses={[addr(), addr({ id: "a2", recipientName: "Sam", isDefault: false })]}
      />,
    )

    await user.click(screen.getByRole("switch")) // billing off → billing picker (auto-expanded)
    await user.click(screen.getByRole("radio", { name: /Sam/ }))
    await placeOrder(user)

    expect(intentBodies.at(-1)).toMatchObject({ addressId: "a1", billingAddressId: "a2" })
  })

  it("blocks pay when billing is OFF with nothing chosen (FR-012)", async () => {
    const user = userEvent.setup()
    render(
      <CheckoutFlow
        initialAddresses={[addr(), addr({ id: "a2", recipientName: "Sam", isDefault: false })]}
      />,
    )

    await user.click(screen.getByRole("switch")) // Off, no billing chosen
    expect(screen.getByRole("button", { name: /continue to payment/i })).toBeDisabled()
  })

  it("toggling billing back ON discards the divergent choice (FR-013)", async () => {
    const user = userEvent.setup()
    render(
      <CheckoutFlow
        initialAddresses={[addr(), addr({ id: "a2", recipientName: "Sam", isDefault: false })]}
      />,
    )

    await user.click(screen.getByRole("switch")) // Off
    await user.click(screen.getByRole("radio", { name: /Sam/ })) // pick a2 for billing
    await user.click(screen.getByRole("switch")) // back ON → discard
    await placeOrder(user)

    expect(intentBodies.at(-1)).not.toHaveProperty("billingAddressId")
  })
})
