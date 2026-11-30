import { OPERATING_TZ, type DeliveryPhotoDTO } from "@effy/shared-types"

const TAKEN = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: OPERATING_TZ })

/**
 * Pilot fix 24: where the driver left the order - the photo taken at the door, one per drop. The link is short-lived
 * and signed (the photo is never public), so the page that shows it is the only place it lives. `id` is what the
 * "delivered" email links to.
 */
export function DeliveryPhotos({ photos }: { photos: readonly DeliveryPhotoDTO[] }) {
  if (photos.length === 0) return null
  return (
    <section id="delivery-photo" aria-labelledby="delivery-photo-title" className="space-y-3">
      <h2 id="delivery-photo-title" className="text-base font-semibold">
        {photos.length === 1 ? "Where we left it" : "Where we left them"}
      </h2>
      <ul className="flex flex-wrap gap-3">
        {photos.map((p) => (
          <li key={p.imageUrl} className="space-y-1">
            <a href={p.imageUrl} target="_blank" rel="noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived link: nothing to optimise or cache */}
              <img
                src={p.imageUrl}
                alt="Your order where the driver left it"
                className="h-48 w-48 rounded-lg border border-border object-cover"
              />
            </a>
            <p className="text-xs text-muted-foreground">Taken {TAKEN.format(new Date(p.takenAt))}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
