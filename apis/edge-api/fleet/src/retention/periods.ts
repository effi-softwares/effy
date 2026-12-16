import { DRIVER_PERSONAL_DAYS, DRIVER_WORK_YEARS } from "@effy/shared-types";

import type { Periods } from "./repository";

/** 131: the operator's periods, from the one statement (`@effy/shared-types/driver-retention.ts`). */
export const RETENTION_PERIODS: Periods = { personalDays: DRIVER_PERSONAL_DAYS, workYears: DRIVER_WORK_YEARS };
