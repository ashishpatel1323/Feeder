package com.nononsenseapps.feeder.model

import androidx.compose.runtime.Immutable
import java.net.URL

@Immutable
data class SiteMetaData(
    val url: URL,
    val alternateFeedLinks: List<AlternateLink>,
    val feedImage: String?,
    /** Lists of links on a page without feeds, to follow one as a page feed (only when asked for). */
    val pageLists: List<PageFeed.PageList> = emptyList(),
)

@Immutable
data class AlternateLink(
    val link: URL,
    val type: String,
)
