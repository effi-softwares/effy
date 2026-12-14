# Customer app - App Store Connect › App Review Information

Paste the text between the two lines into **Notes**. The sign-in fields hold the account and its password (see the operator part).

<!-- paste:start -->
SIGN IN
Choose Sign in, enter the email from the sign-in fields above, then use the password (the account has one; a one-time code is also offered, but it would be emailed to an inbox you cannot read).

DELIVERY ADDRESS
Effy delivers in parts of Melbourne, Australia. The account has a saved address there, "Home": please use it. An address elsewhere is outside Effy's area and the app says so.

PLACING AN ORDER
Add anything to the cart and go to checkout. This account pays with points, and has plenty: turn on points at checkout and no card is needed. Orders placed with this account are test orders: no shop prepares them, and they are cancelled with the points returned after about a day.

ORDERS
Account › Orders already holds a delivered order, one packed and waiting for its delivery time, and a cancelled one with its points returned, so tracking and receipts can be seen straight away.

ACCOUNT DELETION
Please register a new account of your own before testing deletion (a six-digit code is emailed to confirm it), rather than deleting this one: the next review would then find it closed. Account › Privacy & data › Delete account. The account closes at once and is erased after 30 days; signing in during that time shows the date and Restore my account. A web page for deletion is at https://effyshopping.com/delete-account.

PRIVACY
Account › Privacy & data › Privacy policy and Terms of service open inside the app. The app does not track users across other apps or sites.
<!-- paste:end -->

## Operator

- Sign-in fields: the user name is the App Store set's customer address (Olivia Hart, Settings › Review access ›
  App Store set), the password the one `make review-ready` printed when it made the account. Never write the password in
  this repository.
- Before submitting: check the customer's row is **Ready** (a reviewer may have deleted it - Review access shows "Closing";
  saved address, points), and run `make review-check SET=apple`. Reset history if anything looks wrong.
