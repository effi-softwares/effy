# Tour: Disputes (back-office, key `disputes`, version 1, roles admin + manager)

1. **Card disputes** (`data-tour="disputes-list"`) - Every time a customer's bank disputes a card payment, it appears here.
   Open ones come first, the nearest deadline at the top.
2. **Time to answer** (`data-tour="disputes-due"`) - The bank's deadline for Effy's evidence. If it passes with no answer,
   the dispute is lost. You'll also get emails three days and one day before.
3. **Answer in Stripe** (`data-tour="disputes-open"`) - Open a dispute to see the order's facts - what was ordered, where
   and when it was delivered, the photo - and the button that opens it in Stripe, where you send the evidence.
