# Contract: words

Every sentence a driver or staff member reads for this feature lives in ONE file,
`packages/shared-types/src/shared-phones.ts` (`SHARED_PHONE_WORDS`, `pinProblem`, `shortName`), with a Kotlin twin
`apps/driver-mobile/.../core/phones/SharedPhoneWords.kt` pinned to `packages/shared-types/src/shared-phones.fixtures.json`
by tests on both sides. The design canvas is the reference for layout; these are the words.

## Driver app

| Key | Words |
|---|---|
| setup.prompt | Is this a shared Effy phone? |
| setup.explain | Set it up once with a code from the office. After that, drivers sign in here with their own PIN. |
| setup.button | Set up as an Effy phone |
| scan.title | Scan the code shown in back-office |
| scan.explain | Ask the office to open Fleet › Phones › Add a phone. The code works once, for 10 minutes. |
| scan.type | Type the code instead |
| scan.invalid | That code didn't work. Ask the office for a new one. |
| ready.title | This is now an Effy phone |
| ready.explain | Drivers sign in here by tapping their name and entering their own PIN. |
| roster.title | Who's driving? |
| roster.explain | Tap your name, then enter your PIN. |
| roster.today / roster.recent | Working today / Used this phone recently |
| roster.locked | PIN locked · use an email code |
| roster.notListed | I'm not listed |
| pin.enter | Enter your PIN |
| pin.wrong | That PIN isn't right. {n} tries left. (1: "1 try left.") |
| pin.forgot | Forgot your PIN? |
| pin.locked.title / text | Your PIN is locked / After 5 wrong tries your PIN is locked on every Effy phone. Sign in with an email code to choose a new one, or ask the office to unlock it. |
| phone.paused.title / text | PIN sign-in is paused / Too many wrong PINs were tried on this phone. Try again in {mm:ss}, or sign in with an email code. |
| choose.step | Step {n} of 2 |
| choose.title / text | Choose your PIN / 6 digits. You'll use it to sign in on any Effy phone. Keep it to yourself: work done under your PIN is yours. |
| confirm.title / text | Enter it again / So we know it's the one you meant. |
| confirm.mismatch | Those didn't match. Choose your PIN again. |
| tooEasy.title / text | Choose a PIN that's harder to guess / Avoid one digit repeated (111111), straight runs (123456) and your phone number. |
| afterEmail.enter | Enter your PIN so this phone can unlock without a signal. |
| afterEmail.forgot | Forgot it? Choose a new one |
| locked.label | Locked |
| locked.prompt | Enter your PIN to carry on |
| locked.offline | No connection. You can still unlock. |
| locked.switch | Switch driver |
| account.phone | Shared Effy phone |
| account.lock / lockHint | Lock phone / Locks by itself after 10 minutes away |
| account.changePin | Change PIN |
| endShift.button / hint | End shift / Ends your shift and signs you out for the next driver. |
| account.signOut | Sign out |
| endShift.title / text | End your shift? / You'll be signed out of {phone}. The next driver signs in with their own PIN. |
| endShift.personal | You won't be given new work until you start again. (a personal phone) |
| endShift.holding.one / .many | You still have 1 package / You still have {n} packages |
| endShift.holdingText / anyway | Check them in at the hub first. If you end your shift now, they stay in your name. / End shift anyway |
| endShift.sendsFirst | They're sent before your shift ends. |
| endShift.failed / failedText | Your shift hasn't ended / We couldn't end it just now. Try again, or call dispatch. |
| endShift.sent | Everything you did has been sent. |
| handover.title / text | {n} steps are waiting to be sent / They're saved on this phone and will be credited to you. Connect to the internet to send them. |
| handover.retry / back | Try again / Back to work |
| removed.title / text | This phone is no longer set up as an Effy phone / The office removed it, so drivers can't sign in here with a PIN. Sign in with your work email, or ask the office to set it up again. |
| scan.heading | Set up phone |
| roster.failed | Couldn't get the list of drivers |
| refused.title / text / continue | Some steps weren't recorded / Effy couldn't take these. Tell dispatch before you finish. / I've told dispatch |
| error.unrecognised | Effy couldn't recognise this phone. Check its date and time are set automatically, then try again. |
| error.failed | Something went wrong. Try again. |
| signIn.failed | Couldn't sign you in. Try again. |

The file holds a few more (`SHARED_PHONE_WORDS` is the reference).

`pinProblem(pin, contactPhone)` → `"length" | "repeated" | "sequence" | "phone" | null`: not six digits; one digit six
times; each digit one more (or one less) than the last; equal to the last six digits of the contact phone.

`shortName(name, others)` → first word + last word's initial and a full stop ("Priya S."); the full name when another
listed person has the same short name; one word → itself.

## Emails (email-kit, one template `driver-pin` for the three, through notify(), category `important`, email only)

- `driver-pin-set` - "Your Effy PIN was set" / "You set a PIN for signing in on Effy phones at {time}. If this wasn't you,
  call dispatch."
- `driver-pin-changed` - "Your Effy PIN was changed" / same shape.
- `driver-pin-cleared` - "Your Effy PIN was cleared" / "The office cleared your PIN. Next time you sign in on an Effy
  phone, use an email code and choose a new PIN."

## Back-office

Page and dialog words are the design's (`P01`–`P06`). Errors: `phone_name_taken` → "Another phone already has that
name."; `stale` → 104's standard sentence.

## Guided tours (106/107) - appended to `specs/107-backoffice-guided-tours/spec.md`'s inventory

### EP - Phones

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Page heading | Effy phones | Phones drivers share. On these, a driver signs in by tapping their name and entering their own PIN. | |
| 2 | Phone views | Views | Phones in use, or ones that have been removed. | |
| 3 | Search phones | Search | Find a phone by its name, or by the driver signed in on it. | |
| 4 | Signed in now column | Signed in now | Who is using each phone, since when, and whether they signed in with a PIN or an email code. | There are rows |
| 5 | Last reached Effy column | Last reached Effy | A phone not seen for a week is marked. Check it is still at the hub. | There are rows |
| 6 | Add a phone | Add a phone | Name it, then scan the code with the phone. The code works once, for 10 minutes. | Admin or manager |

### EQ - A phone (needs a record)

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 1 | Phone heading | This phone | Its name, and who is signed in on it now. | |
| 2 | Sign-ins table | Sign-ins | Every driver who used this phone, how they signed in and why each sign-in ended. | |
| 3 | Now panel | Now | Who is signed in and when the phone last reached Effy. | |
| 4 | Remove | Remove a phone | For a lost or retired phone. Whoever is signed in is signed out of every phone, and no PIN works on it again. | Admin or manager |
| 5 | Phone activity | Phone activity | Every change to this phone, with who made it. | |

### DD - A driver: one step added (version raised)

| # | Points at | Title | Text | Shown when |
|---|---|---|---|---|
| 7 | Signing in on Effy phones | PIN | Whether they have a PIN for Effy phones. After 5 wrong tries it locks; unlock or clear it here. | |

(Driver activity becomes step 8.) The inventory count in `tours.test.ts` rises from 62 to 64.
