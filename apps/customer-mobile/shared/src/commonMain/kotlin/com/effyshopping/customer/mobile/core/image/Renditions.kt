package com.effyshopping.customer.mobile.core.image

// The twin of `renditionUrl` in `@effy/shared-types/media.ts`, held to `media.fixtures.json`'s cases by `RenditionsTest`.

const val MAX_RENDITION_WIDTH = 1280

/** `<origin>/renditions/<key without extension>/w<width>.webp`, or null for a bad address or width. */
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

/** The smallest copy at least [px] wide, else the largest copy, else the original when there are no copies. */
fun pictureUrl(imageUrl: String, widths: List<Int>, px: Int): String {
    if (widths.isEmpty()) return imageUrl
    val width = widths.sorted().firstOrNull { it >= px } ?: widths.max()
    return renditionUrl(imageUrl, width) ?: imageUrl
}
