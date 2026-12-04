/** @jsxImportSource @email-kit/core */
// A row of the order's product pictures (up to four), under the panel of the delivery emails.
import { Each, type ListPlaceholder, type MaybePlaceholder } from "@email-kit/core"

type Photo = { name: string; imageUrl: string }

export function Photos(p: { readonly of: ListPlaceholder<Photo> | MaybePlaceholder<readonly Photo[]> }) {
  return (
    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
      <tbody>
        <tr>
          <Each of={p.of}>
            {(photo) => (
              <td style={{ padding: "0 10px 0 0" }}>
                <img src={photo.imageUrl} alt={photo.name} width="64" height="64" style={{ display: "block", border: "0", borderRadius: "12px" }} />
              </td>
            )}
          </Each>
        </tr>
      </tbody>
    </table>
  )
}
