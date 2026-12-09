# App Store / Play - Reviewer Notes (customer-mobile)

> ⚠ **The texts to paste are now in [review/](./review/)** (129): one per app and store, checked by `make store-texts`.
> This page keeps the background they were written from.

Paste the relevant note into App Store Connect "App Review Information → Notes" and, where useful, the
Play Console review notes.

## ⚠ Account deletion test - register a throwaway account first

Effy supports in-app account deletion (Apple 5.1.1(v); Google User Data policy). **Please register a
new test account before testing deletion**, rather than deleting the demo account provided.

Deleting the demo account will close it permanently, and the **next** submission's sign-in will then
fail - a repeatedly reported false "login bug" rejection. There is intentionally **no special-cased or
undeletable account** in the app (that would be a weaker, second authorization path), so the demo
account deletes like any other.

**To test deletion:**
1. Register a new account with any email you control (a 6-digit code is emailed to confirm it).
2. Go to **Account → Privacy & data → Delete account**. The screen shows what is erased, what is kept and why, and the
   dates. Choose **Continue**.
3. Enter the 6-digit code emailed to you and choose **Delete my account**.
4. "Your account is closed" confirms it, and an email does too.

**What happens next.** This is deletion, not deactivation. The account closes straight away and is erased for good after
30 days, automatically: no support request is involved, and an email confirms when it is done. During the 30 days the
owner can change their mind: signing in shows the date and **Restore my account**. Signing in alone restores nothing.

If an order is on its way, the screen names it and the latest date deletion becomes possible (7 days after ordering).

A public web deletion path, which needs no app, is at `https://effyshopping.com/delete-account`.

## Demo credentials

- Provided in App Store Connect / Play Console credentials fields (operator to supply).
- **Use the password.** Choose the demo email, then enter the password given in the credentials field; no emailed code is
  needed. (Effy also offers a one-time code by email, which a reviewer can't receive for the demo address.)
- Operator: the demo account is an ordinary customer **with a password set**. The password goes in the stores' credentials
  fields only, never in this repository. Before each submission, sign in with it once; if it was deleted, make another.

## Privacy policy & data

- In-app: **Account → Privacy & data → Privacy policy** and **Terms of service**.
- Public: `https://effyshopping.com/legal/privacy-policy`.
- The app does not track users across other apps/sites for advertising; there is no ATT prompt.
