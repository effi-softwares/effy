// 131: a departed driver's PIN and phone sign-ins, erased with their other personal details 90 days after they left
// (fleet `retention/`). Here, so the Effy-phone tables keep their one writer (`phones.guard.test.ts`). A phone's count of
// wrong PINs stays, without the driver.
import type { Queryable } from "../lib/db";

export async function erasePhoneDataFor(tx: Queryable, driverId: string): Promise<void> {
  await tx.query(`DELETE FROM public.driver_pin WHERE driver_id = $1`, [driverId]);
  await tx.query(`DELETE FROM public.phone_pin_grant WHERE driver_id = $1`, [driverId]);
  await tx.query(`UPDATE public.phone_pin_attempt SET driver_id = NULL WHERE driver_id = $1`, [driverId]);
  await tx.query(`DELETE FROM public.phone_session WHERE driver_id = $1`, [driverId]);
}
