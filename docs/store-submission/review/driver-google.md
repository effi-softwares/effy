# Driver app - Play Console › App content › App access

Paste the text between the two lines into **Any other information required to access your app**. Choose "All or some functionality is restricted" and put the account and its code in the user name and password fields.

<!-- paste:start -->
Effy Driver is for Effy's own employed delivery drivers; there is no sign-up in the app.

SIGN IN
Use the email and the six-digit code in the user name and password fields. Enter the email, then type the code on the code screen. No email is sent to this account; the code works again in later sessions.

WHAT YOU WILL SEE
The account (driver Jack Turner) always has a route ready, at any time of day: a pickup at the warehouse "Laneway Pantry", then three drops in Kingsmere. All of it is made up for review: none of it is a real customer or warehouse.

TRY THIS
1. Home shows the route. Open it and go to the pickup stop.
2. There are no printed labels for you to scan. For each bag, type the code the app shows beside it, or tick it by hand. One bag is chilled; one order comes in two bags, and both are asked for.
3. Deliver: take a photo as proof (any photo will do) for two drops. For the third, choose that you could not deliver it and photograph the door, then finish the return stop the app adds.
4. When the route is done, a new demo route appears within a minute or two, so you can go through it again.

Account shows the driver's details, their avatar, notifications, and the privacy notice, terms and driver handbook, which open inside the app.

SHARED EFFY PHONES (optional)
Effy's company phones are shared: once a phone is set up as an "Effy phone", drivers pick their name on it and sign in with a personal PIN. You can try this on your own device:
1. If you are signed in: Account, then sign out. On the sign-in screen, tap "Set up as an Effy phone".
2. Enter this setup code: [REVIEW PHONE SETUP CODE]
3. Your phone becomes an Effy phone. "Who's driving?" lists Jack Turner and Ava Collins. Tap Jack Turner, sign in once with the email and code above, then choose a six-digit PIN.
4. From then on, tap the name and enter the PIN. The phone locks itself after a while away, and "Switch driver" or "End shift" hand it over.
Ava Collins is a second driver for a second reviewer: [SECOND DRIVER EMAIL], with the same code. To make the phone an ordinary one again, delete and reinstall the app.

The camera is used to scan bag labels and photograph proof of delivery. While a driver is on shift and the app is in use, it shares the phone's location with Effy so their next route can start from where they are; it never does so off shift.
<!-- paste:end -->

## Operator

- Sign-in fields: the user name is driver 1's address (Jack Turner, Settings › Review access › Google Play set); the password
  field holds the set's six-digit driver code. Both of the set's drivers share it. A code is shown once, when you set it
  there (or by `make review-ready`); replacing it signs both out.
- Replace `[SECOND DRIVER EMAIL]` with driver 2's address (Ava Collins, same page) and `[REVIEW PHONE SETUP CODE]` with the
  Google Play set's phone setup code when pasting. Both work only while the Google Play set is on.
- Before submitting: turn the Google Play set on with an end date after the expected review, check its three rows are
  **Ready**, and run `make review-check SET=google`.
- Never write a code in this file or anywhere else in the repository.
