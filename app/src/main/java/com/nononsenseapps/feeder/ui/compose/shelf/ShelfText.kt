package com.nononsenseapps.feeder.ui.compose.shelf

/** Text rules shared by the Books tabs. Same as the web app's Shelf.tsx. */
object ShelfText {
    private val TAGS = Regex("\\{[^}]*\\}")
    private val LIBGEN = Regex("\\s*\\blibgen\\.\\w+\\s*$", RegexOption.IGNORE_CASE)
    private val SEPARATOR = Regex("\\s+--\\s+")
    private val HASH = Regex("^[0-9a-f]{12,}$", RegexOption.IGNORE_CASE)
    private val COPY = Regex("\\s*\\(\\d+\\)(\\s+\\d+)?\\s*$")
    private val SPACES = Regex("\\s{2,}")

    /**
     * A title made from a file name, tidied: "Title -- Author -- 2005 -- Publisher -- 174ec0…" becomes
     * "Title", and "{…}" tags, "libgen.li" and copy numbers such as "(1) 1" go.
     */
    fun tidyTitle(raw: String): String {
        var t = raw.replace(TAGS, " ").replace(LIBGEN, "")
        val parts = t.split(SEPARATOR)
        if (parts.size >= 3 || (parts.size == 2 && HASH.matches(parts[1].trim()))) t = parts[0]
        t = t.replace(COPY, "").replace(SPACES, " ").trim()
        return t.ifEmpty { raw.trim() }
    }

    /** zimit puts "-" when a site has no description */
    fun description(d: String): String? = d.takeUnless { it.isBlank() || it.all { c -> c in " -–—." } }
}
