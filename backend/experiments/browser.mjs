import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { dates } from "./checks.mjs";
import { bookings } from "../src/compiled/reservations.js";
export async function browserCheck(h, owner, output) {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_BIN,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const user = await h.user(),
      v = await h.vehicle(owner, "BrowserCity"),
      context = await browser.newContext({
        viewport: { width: 1280, height: 820 },
        locale: "en-IN",
      });
    await context.addInitScript(
      ({ token, id }) => {
        localStorage.setItem("rentx_token", token);
        localStorage.setItem(
          "rentx_user",
          JSON.stringify({ _id: id, name: "Demo customer", role: "CUSTOMER" }),
        );
      },
      { token: user.token, id: String(user._id) },
    );
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(h.base + "/assistant");
    const trip = dates(140);
    await page.getByLabel("Pickup city").fill(v.city);
    await page.getByLabel("Pickup date").fill(trip.pickupDate);
    await page.getByLabel("Return date").fill(trip.returnDate);
    await page.getByRole("button", { name: "Find available vehicles" }).click();
    await page.getByRole("button", { name: "Review quote" }).click();
    const approve = page.getByRole("button", {
      name: "Approve reservation hold",
    });
    await approve.waitFor();
    assert.equal(await bookings().countDocuments({ vehicle: v._id }), 0);
    await page.screenshot({
      path: join(output, "assistant-desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    await page.screenshot({
      path: join(output, "assistant-mobile.png"),
      fullPage: true,
    });
    await approve.click();
    await page.getByRole("link", { name: "Continue to payment" }).click();
    await page.getByRole("button", { name: "Pay with Razorpay" }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Pay with Razorpay" }).waitFor();
    assert.equal(
      await bookings().countDocuments({ vehicle: v._id, user: user._id }),
      1,
    );
    assert.deepEqual(errors, []);
    return {
      browser: await browser.version(),
      desktop: [1280, 820],
      mobile: [390, 844],
      overflow: false,
      holdsBeforeApproval: 0,
      holdsAfterApproval: 1,
      checkoutSurvivedReload: true,
      uncaughtPageErrors: errors.length,
    };
  } finally {
    await browser.close();
  }
}
