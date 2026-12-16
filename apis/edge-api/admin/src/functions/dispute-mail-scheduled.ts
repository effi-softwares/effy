// 130: every 5 minutes - the staff emails about card disputes (src/disputes/sender.ts).
import { logger } from "@effy/edge-shared";

import { sendDisputeEmails } from "../disputes/sender";

export const handler = async (): Promise<void> => {
  const out = await sendDisputeEmails();
  if (out.sent > 0) logger.info(out, "disputes: staff emails sent");
};
