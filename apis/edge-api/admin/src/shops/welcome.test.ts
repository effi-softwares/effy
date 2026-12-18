import { afterEach, describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn());
vi.mock("@effy/emails/send", () => ({ sendEmail }));

import { sendShopWelcome } from "./welcome";

afterEach(() => {
  delete process.env.SHOP_WEB_URL;
  sendEmail.mockReset();
});

describe("the shop welcome email", () => {
  it("greets by first name, names the shop, the role in back-office's words and the console", async () => {
    process.env.SHOP_WEB_URL = "https://shop.dev.effyshopping.com";
    await sendShopWelcome("al@effy.test", { name: "Al Jones", shopName: "Fitzroy Fresh", role: "shop_staff" });
    expect(sendEmail).toHaveBeenCalledWith(
      "shop-welcome",
      { firstName: "Al", shopName: "Fitzroy Fresh", role: "Warehouse staff", shopUrl: "https://shop.dev.effyshopping.com" },
      { to: "al@effy.test", audience: "shop" },
      expect.anything(),
    );
  });

});
