import type { LucideIcon } from "lucide-react";
import { CircleAlert, CircleCheck, CircleSlash, Forward, PackageCheck, PackageOpen, Truck, Undo2 } from "lucide-react";

import { Badge } from "@effy/design-system/ui";
import { STATUS_TONE, type PackageStatus, type PackageStatusView } from "@effy/shared-types";

/**
 * Where a package is, as one pill on both consoles - one of the eight words (134). The word is the server's
 * (`view.word`, from `STATUS_WORD`); this never maps a status itself. The tone reinforces it; a driver's name follows
 * when the view has one (a warehouse's never does), and the one-line detail sits beside it - in the problem colour only
 * when the package will not arrive. `icons` puts each status's icon in front.
 */
const STATUS_ICON: Record<PackageStatus, LucideIcon> = {
  preparing: PackageOpen,
  ready: PackageCheck,
  with_driver: Truck,
  returning: Undo2,
  delivered: CircleCheck,
  sent_by_courier: Forward,
  could_not_deliver: CircleAlert,
  cancelled: CircleSlash,
};

export function PackageStatusPill({
  view,
  showDetail = true,
  icons = false,
}: {
  view: PackageStatusView;
  showDetail?: boolean;
  icons?: boolean;
}) {
  const Icon = STATUS_ICON[view.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant={STATUS_TONE[view.status]}>
        {icons ? <Icon aria-hidden="true" /> : null}
        {view.word}
      </Badge>
      {view.driverName ? <span className="text-sm text-muted-foreground">{view.driverName}</span> : null}
      {showDetail && view.detail ? (
        <span className={view.status === "could_not_deliver" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>{view.detail}</span>
      ) : null}
    </span>
  );
}
