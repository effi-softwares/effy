package com.effyshopping.driver.mobile.core.phones

/**
 * A copy of `packages/shared-types/src/shared-phones.fixtures.json`, embedded because `commonTest` cannot read a file
 * on every target. `shared-phones.test.ts` fails when the two differ.
 */
internal const val SHARED_PHONES_FIXTURE = """{
  "words": {
    "setup.prompt": "Is this a shared Effy phone?",
    "setup.explain": "Set it up once with a code from the office. After that, drivers sign in here with their own PIN.",
    "setup.button": "Set up as an Effy phone",
    "scan.heading": "Set up phone",
    "scan.title": "Scan the code shown in back-office",
    "scan.explain": "Ask the office to open Fleet › Phones › Add a phone. The code works once, for 10 minutes.",
    "scan.type": "Type the code instead",
    "scan.typeLabel": "Code from back-office",
    "scan.invalid": "That code didn't work. Ask the office for a new one.",
    "scan.nameTaken": "Another phone already has that name. Ask the office to choose another one.",
    "ready.title": "This is now an Effy phone",
    "ready.explain": "Drivers sign in here by tapping their name and entering their own PIN.",
    "ready.point1.title": "Each driver signs in as themselves",
    "ready.point1.text": "Every step is credited to whoever is signed in.",
    "ready.point2.title": "Locks itself when put away",
    "ready.point2.text": "After 10 minutes away, the driver's PIN opens it again.",
    "ready.point3.title": "End shift hands it over",
    "ready.point3.text": "Signs the driver out, ready for the next one.",
    "ready.continue": "Continue",
    "roster.title": "Who's driving?",
    "roster.explain": "Tap your name, then enter your PIN.",
    "roster.today": "Working today",
    "roster.recent": "Used this phone recently",
    "roster.locked": "PIN locked · use an email code",
    "roster.noPin": "No PIN yet · use an email code",
    "roster.notListed": "I'm not listed",
    "roster.search": "Find your name",
    "roster.failed": "Couldn't get the list of drivers",
    "roster.empty": "Nobody has used this phone yet. Sign in with your work email.",
    "line.collection": "Collection run · {time}",
    "line.delivery": "Delivery round · {time}",
    "line.yesterday": "Here yesterday",
    "line.today": "Here today",
    "line.day": "Here on {day}",
    "line.date": "Here on {date}",
    "pin.enter": "Enter your PIN",
    "pin.signingIn": "Signing you in…",
    "pin.wrong.many": "That PIN isn't right. {n} tries left.",
    "pin.wrong.one": "That PIN isn't right. 1 try left.",
    "pin.forgot": "Forgot your PIN?",
    "pin.back": "Choose someone else",
    "pin.locked.title": "Your PIN is locked",
    "pin.locked.text": "After 5 wrong tries your PIN is locked on every Effy phone. Sign in with an email code to choose a new one, or ask the office to unlock it.",
    "pin.locked.email": "Sign in with an email code",
    "phone.paused.title": "PIN sign-in is paused",
    "phone.paused.text": "Too many wrong PINs were tried on this phone. Try again in {wait}, or sign in with an email code.",
    "choose.step": "Step {n} of 2",
    "choose.title": "Choose your PIN",
    "choose.text": "6 digits. You'll use it to sign in on any Effy phone. Keep it to yourself: work done under your PIN is yours.",
    "confirm.title": "Enter it again",
    "confirm.text": "So we know it's the one you meant.",
    "confirm.mismatch": "Those didn't match. Choose your PIN again.",
    "tooEasy.title": "Choose a PIN that's harder to guess",
    "tooEasy.text": "Avoid one digit repeated (111111), straight runs (123456) and your phone number.",
    "afterEmail.title": "Enter your PIN",
    "afterEmail.text": "Enter your PIN so this phone can unlock without a signal.",
    "afterEmail.forgot": "Forgot it? Choose a new one",
    "change.current": "Enter your current PIN",
    "change.title": "Change your PIN",
    "change.done": "Your PIN is changed.",
    "locked.label": "Locked",
    "locked.prompt": "Enter your PIN to carry on",
    "locked.offline": "No connection. You can still unlock.",
    "locked.switch": "Switch driver",
    "locked.needsSignal": "Too many tries. Connect to the internet to try your PIN again.",
    "account.phone": "Shared Effy phone",
    "account.lock": "Lock phone",
    "account.lockHint": "Locks by itself after 10 minutes away",
    "account.changePin": "Change PIN",
    "account.signOut": "Sign out",
    "endShift.button": "End shift",
    "endShift.hint": "Ends your shift and signs you out for the next driver.",
    "endShift.title": "End your shift?",
    "endShift.text": "You'll be signed out of {phone}. The next driver signs in with their own PIN.",
    "endShift.personal": "You won't be given new work until you start again.",
    "endShift.holding.one": "You still have 1 package",
    "endShift.holding.many": "You still have {n} packages",
    "endShift.holdingText": "Check them in at the hub first. If you end your shift now, they stay in your name.",
    "endShift.anyway": "End shift anyway",
    "endShift.sendsFirst": "They're sent before your shift ends.",
    "endShift.failed": "Your shift hasn't ended",
    "endShift.failedText": "We couldn't end it just now. Try again, or call dispatch.",
    "endShift.sent": "Everything you did has been sent.",
    "endShift.cancel": "Cancel",
    "handover.title.one": "1 step is waiting to be sent",
    "handover.title.many": "{n} steps are waiting to be sent",
    "handover.text": "They're saved on this phone and will be credited to you. Connect to the internet to send them.",
    "handover.retry": "Try again",
    "handover.back": "Back to work",
    "removed.title": "This phone is no longer set up as an Effy phone",
    "removed.text": "The office removed it, so drivers can't sign in here with a PIN. Sign in with your work email, or ask the office to set it up again.",
    "removed.button": "Sign in with work email",
    "signIn.failed": "Couldn't sign you in. Try again.",
    "refused.title": "Some steps weren't recorded",
    "refused.text": "Effy couldn't take these. Tell dispatch before you finish.",
    "refused.continue": "I've told dispatch",
    "error.offline": "No connection. Connect to the internet and try again.",
    "error.unrecognised": "Effy couldn't recognise this phone. Check its date and time are set automatically, then try again.",
    "error.failed": "Something went wrong. Try again."
  },
  "pins": [
    {
      "pin": "482913",
      "phone": null,
      "problem": null
    },
    {
      "pin": "48291",
      "phone": null,
      "problem": "length"
    },
    {
      "pin": "4829131",
      "phone": null,
      "problem": "length"
    },
    {
      "pin": "48291a",
      "phone": null,
      "problem": "length"
    },
    {
      "pin": "",
      "phone": null,
      "problem": "length"
    },
    {
      "pin": "٤٨٢٩١٣",
      "phone": null,
      "problem": "length"
    },
    {
      "pin": "000000",
      "phone": null,
      "problem": "repeated"
    },
    {
      "pin": "777777",
      "phone": null,
      "problem": "repeated"
    },
    {
      "pin": "123456",
      "phone": null,
      "problem": "sequence"
    },
    {
      "pin": "456789",
      "phone": null,
      "problem": "sequence"
    },
    {
      "pin": "654321",
      "phone": null,
      "problem": "sequence"
    },
    {
      "pin": "987654",
      "phone": null,
      "problem": "sequence"
    },
    {
      "pin": "890123",
      "phone": null,
      "problem": null
    },
    {
      "pin": "112233",
      "phone": null,
      "problem": null
    },
    {
      "pin": "345002",
      "phone": "0412 345 002",
      "problem": "phone"
    },
    {
      "pin": "345003",
      "phone": "0412 345 002",
      "problem": null
    },
    {
      "pin": "345002",
      "phone": "+61 412-345-002",
      "problem": "phone"
    },
    {
      "pin": "345002",
      "phone": "",
      "problem": null
    }
  ],
  "names": [
    {
      "name": "Priya Sharma",
      "others": [
        "Tom Reid"
      ],
      "short": "Priya S.",
      "initials": "PS"
    },
    {
      "name": "Priya Sharma",
      "others": [
        "Priya Singh",
        "Priya Sharma"
      ],
      "short": "Priya Sharma",
      "initials": "PS"
    },
    {
      "name": "Priya Anand Sharma",
      "others": [],
      "short": "Priya S.",
      "initials": "PS"
    },
    {
      "name": "Madonna",
      "others": [],
      "short": "Madonna",
      "initials": "M"
    },
    {
      "name": "  tom   reid ",
      "others": [],
      "short": "tom R.",
      "initials": "TR"
    },
    {
      "name": "T Van Driver",
      "others": [],
      "short": "T Van Driver",
      "initials": "TD"
    },
    {
      "name": "J. Reid",
      "others": [
        "Priya Sharma"
      ],
      "short": "J. Reid",
      "initials": "JR"
    },
    {
      "name": "",
      "others": [],
      "short": "",
      "initials": ""
    }
  ],
  "codes": [
    {
      "input": "K7P4QX2MN",
      "code": "K7P4QX2MN"
    },
    {
      "input": "k7p 4qx 2mn",
      "code": "K7P4QX2MN"
    },
    {
      "input": "effy-phone:1:K7P4QX2MN",
      "code": "K7P4QX2MN"
    },
    {
      "input": "K7P4QX2M",
      "code": null
    },
    {
      "input": "K7P4QX2MNN",
      "code": null
    },
    {
      "input": "K7P4QX2M0",
      "code": null
    },
    {
      "input": "https://example.com",
      "code": null
    },
    {
      "input": "effy-phone:2:K7P4QX2MN",
      "code": null
    },
    {
      "input": "",
      "code": null
    }
  ],
  "canonical": [
    {
      "method": "GET",
      "path": "/driver/v1/phone/roster",
      "time": "1796025600",
      "nonce": "AAAAAAAAAAAAAAAAAAAAAA",
      "body": "",
      "expected": "effy-phone-v1\nGET\n/driver/v1/phone/roster\n1796025600\nAAAAAAAAAAAAAAAAAAAAAA\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    {
      "method": "POST",
      "path": "/driver/v1/phone/sign-in",
      "time": "1796025600",
      "nonce": "q1w2e3r4t5y6u7i8o9p0aa",
      "body": "{\"driverId\":\"7c1d7c1e-0000-4000-8000-000000000001\",\"pin\":\"482913\"}",
      "expected": "effy-phone-v1\nPOST\n/driver/v1/phone/sign-in\n1796025600\nq1w2e3r4t5y6u7i8o9p0aa\nef6e42b4d400746cbca949bf3cd69b359a86fc260b141d9a8a8469bf637cd39a"
    }
  ]
}"""
