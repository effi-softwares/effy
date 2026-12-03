package com.effyshopping.customer.mobile.core.image

/**
 * A shopper picture's smaller copies (086), the app's twin of `renditionUrl` in `@effy/shared-types/media.ts`: the server sends
 * the permanent address and the widths that exist (`imageWidths`), and each copy lives at
 * `<origin>/renditions/<key without extension>/w<width>.webp`. Held to the same cases as `media.fixtures.json` by
 * `RenditionsTest`.
 */

/** No copy is wider than this (`MAX_RENDITION_WIDTH`). */
const val MAX_RENDITION_WIDTH = 1280

/** The address of one copy, or null when [imageUrl] is not an absolute address or [width] is outside 1..[MAX_RENDITION_WIDTH]. */
fun renditionUrl(imageUrl: String, width: Int): String? {
    if (width !in 1..MAX_RENDITION_WIDTH) return null
    val scheme = imageUrl.indexOf("://")
    if (scheme < 0) return null
    val slash = imageUrl.indexOf('/', scheme + 3)
    if (slash < 0) return null
    val path = imageUrl.substring(slash + 1).substringBefore('?').substringBefore('#').trimStart('/')
    val lastSlash = path.lastIndexOf('/')
    val dot = path.lastIndexOf('.')
    val stem = if (dot > lastSlash) path.substring(0, dot) else path
    return "${imageUrl.substring(0, slash)}/renditions/$stem/w$width.webp"
}

/**
 * The address to load for a picture drawn [px] pixels wide: the smallest copy at least that wide, else the largest copy there is
 * (a little soft beats a megabyte), else the original when no copy exists yet.
 */
fun pictureUrl(imageUrl: String, widths: List<Int>, px: Int): String {
    if (widths.isEmpty()) return imageUrl
    val width = widths.sorted().firstOrNull { it >= px } ?: widths.max()
    return renditionUrl(imageUrl, width) ?: imageUrl
}
