package com.nononsenseapps.feeder.ui.compose.html

import androidx.collection.ArrayMap
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.indication
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.DisableSelection
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.PlayCircleOutline
import androidx.compose.material.icons.outlined.Terrain
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.input.pointer.PointerType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.BaselineShift
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewLightDark
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import androidx.compose.ui.zIndex
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Precision
import coil3.size.Scale
import coil3.size.Size
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.model.html.Coordinate
import com.nononsenseapps.feeder.model.html.LinearArticle
import com.nononsenseapps.feeder.model.html.LinearAudio
import com.nononsenseapps.feeder.model.html.LinearBlockQuote
import com.nononsenseapps.feeder.model.html.LinearElement
import com.nononsenseapps.feeder.model.html.LinearImage
import com.nononsenseapps.feeder.model.html.LinearImageSource
import com.nononsenseapps.feeder.model.html.LinearList
import com.nononsenseapps.feeder.model.html.LinearListItem
import com.nononsenseapps.feeder.model.html.LinearTable
import com.nononsenseapps.feeder.model.html.LinearTableCellItem
import com.nononsenseapps.feeder.model.html.LinearTableCellItemType
import com.nononsenseapps.feeder.model.html.LinearText
import com.nononsenseapps.feeder.model.html.LinearTextAnnotation
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationBold
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationCode
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationFont
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH1
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH2
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH3
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH4
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH5
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationH6
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationItalic
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationLink
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationMonospace
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationStrikethrough
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationSubscript
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationSuperscript
import com.nononsenseapps.feeder.model.html.LinearTextAnnotationUnderline
import com.nononsenseapps.feeder.model.html.LinearTextBlockStyle
import com.nononsenseapps.feeder.model.html.LinearVideo
import com.nononsenseapps.feeder.model.youtube.youtubeVideoId
import com.nononsenseapps.feeder.ui.compose.coil.RestrainedFillWidthScaling
import com.nononsenseapps.feeder.ui.compose.coil.RestrainedFitScaling
import com.nononsenseapps.feeder.ui.compose.coil.rememberTintedVectorPainter
import com.nononsenseapps.feeder.ui.compose.feedarticle.YouTubeVideoBlock
import com.nononsenseapps.feeder.ui.compose.highlights.CommentDot
import com.nononsenseapps.feeder.ui.compose.highlights.HighlightMark
import com.nononsenseapps.feeder.ui.compose.highlights.HighlightTextColor
import com.nononsenseapps.feeder.ui.compose.highlights.LocalCommentDots
import com.nononsenseapps.feeder.ui.compose.highlights.LocalCommentNumbers
import com.nononsenseapps.feeder.ui.compose.highlights.LocalHighlightMarks
import com.nononsenseapps.feeder.ui.compose.highlights.LocalUserHighlights
import com.nononsenseapps.feeder.ui.compose.highlights.ParagraphComments
import com.nononsenseapps.feeder.ui.compose.highlights.SketchChip
import com.nononsenseapps.feeder.ui.compose.highlights.SketchStrip
import com.nononsenseapps.feeder.ui.compose.highlights.background
import com.nononsenseapps.feeder.ui.compose.highlights.commentDots
import com.nononsenseapps.feeder.ui.compose.highlights.commentNumbers
import com.nononsenseapps.feeder.ui.compose.highlights.highlightLocator
import com.nononsenseapps.feeder.ui.compose.highlights.highlightMarks
import com.nononsenseapps.feeder.ui.compose.highlights.highlightTexts
import com.nononsenseapps.feeder.ui.compose.highlights.sketchStrips
import com.nononsenseapps.feeder.ui.compose.highlights.visitTexts
import com.nononsenseapps.feeder.ui.compose.images.rememberImageViewer
import com.nononsenseapps.feeder.ui.compose.layouts.Table
import com.nononsenseapps.feeder.ui.compose.layouts.TableCell
import com.nononsenseapps.feeder.ui.compose.layouts.TableData
import com.nononsenseapps.feeder.ui.compose.readaloud.LocalReadAloudTapHandler
import com.nononsenseapps.feeder.ui.compose.readaloud.LocalSpeechFocusTarget
import com.nononsenseapps.feeder.ui.compose.readaloud.LocalSpeechHighlights
import com.nononsenseapps.feeder.ui.compose.readaloud.LocalSpeechWordHighlights
import com.nononsenseapps.feeder.ui.compose.readaloud.ReadAloudTapHandler
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechHighlight
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechHighlightIndex
import com.nononsenseapps.feeder.ui.compose.readaloud.speechOffsetOf
import com.nononsenseapps.feeder.ui.compose.readaloud.wordRangeAt
import com.nononsenseapps.feeder.ui.compose.text.WithBidiDeterminedLayoutDirection
import com.nononsenseapps.feeder.ui.compose.text.WithTooltipIfNotBlank
import com.nononsenseapps.feeder.ui.compose.text.asFontFamily
import com.nononsenseapps.feeder.ui.compose.text.rememberMaxImageWidth
import com.nononsenseapps.feeder.ui.compose.theme.CodeBlockBackground
import com.nononsenseapps.feeder.ui.compose.theme.CodeInlineStyle
import com.nononsenseapps.feeder.ui.compose.theme.LinkTextStyle
import com.nononsenseapps.feeder.ui.compose.theme.LocalDimens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import com.nononsenseapps.feeder.ui.compose.theme.LocalTypographySettings
import com.nononsenseapps.feeder.ui.compose.theme.OnCodeBlockBackground
import com.nononsenseapps.feeder.ui.compose.theme.hasImageAspectRatioInReader
import com.nononsenseapps.feeder.ui.compose.utils.ProvideScaledText
import com.nononsenseapps.feeder.ui.compose.utils.WithAllPreviewProviders
import com.nononsenseapps.feeder.ui.compose.utils.focusableInNonTouchMode
import com.nononsenseapps.feeder.util.logDebug
import kotlin.math.abs

private const val LOG_TAG = "FEEDER_LINEARCON"

fun LazyListScope.linearArticleContent(
    articleContent: LinearArticle,
    onLinkClick: (url: String, index: Int?) -> Unit,
) {
    items(
        count = articleContent.elements.size,
        contentType = { index -> articleContent.elements[index].lazyListContentType },
    ) { index ->
        ProvideTextStyle(
            MaterialTheme.typography.bodyLarge.merge(
                TextStyle(color = MaterialTheme.colorScheme.onBackground),
            ),
        ) {
            BoxWithConstraints(
                modifier = Modifier.fillMaxWidth(),
                contentAlignment = Alignment.Center,
            ) {
                LinearElementContent(
                    linearElement = articleContent.elements[index],
                    idToIndex = articleContent.idToIndex,
                    allowHorizontalScroll = true,
                    onLinkClick = onLinkClick,
                    modifier =
                        Modifier
                            .widthIn(max = minOf(maxWidth, LocalDimens.current.maxReaderWidth))
                            .fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
fun ColumnArticleContent(
    articleContent: LinearArticle,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
    onElementPosition: (index: Int, yPosition: Float) -> Unit = { _, _ -> },
    speechHighlight: SpeechHighlight? = null,
    isReadingAloud: Boolean = false,
    onReadAloudFrom: ((speechOffset: Int) -> Unit)? = null,
    fastReading: Boolean = false,
) {
    val speechIndex =
        remember(articleContent, speechHighlight?.text) {
            speechHighlight?.let { SpeechHighlightIndex(articleContent, it.text) }
        }
    val highlights =
        remember(speechIndex, speechHighlight?.segment) {
            speechHighlight?.let { speechIndex?.highlights(it.segment) } ?: emptyMap()
        }
    val wordHighlights =
        remember(speechIndex, speechHighlight?.word) {
            speechHighlight?.word?.let { speechIndex?.highlights(it) } ?: emptyMap()
        }
    val focusTarget =
        remember(speechIndex, speechHighlight) {
            speechHighlight?.takeIf { it.followSpokenText }?.let { speechIndex?.focusTarget(it.segment, it.focusRequestId) }
        }
    // The reader's own highlights (colors and notes), found in the text shown
    val userHighlights = LocalUserHighlights.current
    val locator = remember(articleContent) { highlightLocator(articleContent) }
    SideEffect { userHighlights?.locator = locator }
    val marks =
        remember(articleContent, locator, userHighlights?.list) {
            userHighlights?.let { highlightMarks(articleContent, locator, it.marked) } ?: emptyMap()
        }
    val strips =
        remember(articleContent, locator, userHighlights?.list) {
            userHighlights?.let { sketchStrips(articleContent, locator, it.sketches) } ?: emptyMap()
        }
    // Comments are numbered in reading order: the card and a dot after the words show the number
    val commentNumbers =
        remember(articleContent, locator, userHighlights?.list) {
            userHighlights?.let { commentNumbers(locator, it.commented) } ?: emptyMap()
        }
    val dots =
        remember(articleContent, locator, commentNumbers) {
            userHighlights?.let { commentDots(articleContent, locator, it.commented, commentNumbers) } ?: emptyMap()
        }
    val commentsAt =
        remember(articleContent, locator, userHighlights?.list, commentNumbers) {
            userHighlights
                ?.let { sketchStrips(articleContent, locator, it.commented, byStart = true) }
                ?.mapValues { (_, list) -> list.sortedBy { commentNumbers[it.id] ?: Int.MAX_VALUE } }
                ?: emptyMap()
        }
    val currentOnReadAloudFrom by rememberUpdatedState(onReadAloudFrom)
    val tapHandler =
        remember(articleContent, isReadingAloud, onReadAloudFrom != null) {
            if (onReadAloudFrom == null) {
                null
            } else {
                ReadAloudTapHandler(isReadingAloud) { text, index ->
                    articleContent.speechOffsetOf(text, index)?.let { currentOnReadAloudFrom?.invoke(it) }
                }
            }
        }
    CompositionLocalProvider(
        LocalSpeechHighlights provides highlights,
        LocalHighlightMarks provides marks,
        LocalCommentDots provides dots,
        LocalCommentNumbers provides commentNumbers,
        LocalSpeechWordHighlights provides wordHighlights,
        LocalSpeechFocusTarget provides focusTarget,
        LocalReadAloudTapHandler provides tapHandler,
        LocalFastReading provides fastReading,
    ) {
        // Paragraphs about a line apart: the gap grows with the reader's text size
        val paragraphGap = (16f * LocalTypographySettings.current.fontScale).dp
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            // Same spacing and alignment as the reader column it sits in (ReaderView)
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(paragraphGap),
                modifier = Modifier.fillMaxWidth(),
            ) {
                articleContent.elements.forEachIndexed { index, element ->
                    ProvideTextStyle(
                        MaterialTheme.typography.bodyLarge
                            .merge(
                                TextStyle(color = MaterialTheme.colorScheme.onBackground),
                            ),
                    ) {
                        BoxWithConstraints(
                            modifier =
                                Modifier
                                    .fillMaxWidth()
                                    .onGloballyPositioned { coordinates ->
                                        onElementPosition(index, coordinates.positionInRoot().y)
                                    },
                            contentAlignment = Alignment.Center,
                        ) {
                            val elementSketches = strips[index].orEmpty()
                            // Room beside the text (tablets, wide windows): sketches sit in the right
                            // margin, level with their paragraph, and a pen tap there starts one. The
                            // column gives up a little width so a split-screen tablet still has a margin
                            val readerWidth =
                                if (maxWidth - MARGIN_MIN * 2 >= MIN_COLUMN) {
                                    minOf(maxWidth - MARGIN_MIN * 2, LocalDimens.current.maxReaderWidth)
                                } else {
                                    minOf(maxWidth, LocalDimens.current.maxReaderWidth)
                                }
                            val side = (maxWidth - readerWidth) / 2
                            val paragraph = remember(element) { element.firstText() }
                            val onSketchParagraph = userHighlights?.onSketchParagraph
                            val elementComments = commentsAt[index].orEmpty()
                            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                                if (side >= MARGIN_MIN && (elementSketches.isNotEmpty() || (paragraph != null && onSketchParagraph != null))) {
                                    Box(Modifier.fillMaxWidth()) {
                                        LinearElementContent(
                                            linearElement = element,
                                            idToIndex = articleContent.idToIndex,
                                            allowHorizontalScroll = true,
                                            onLinkClick = onLinkClick,
                                            modifier = Modifier.align(Alignment.TopCenter).width(readerWidth),
                                        )
                                        if (paragraph != null && onSketchParagraph != null) {
                                            Box(Modifier.matchParentSize()) {
                                                MarginPenSpot(
                                                    onPen = { onSketchParagraph(paragraph, locator.anchorOf(paragraph)) },
                                                    modifier = Modifier.align(Alignment.TopEnd).fillMaxHeight().width(side),
                                                )
                                            }
                                        }
                                        if (elementSketches.isNotEmpty()) {
                                            Column(
                                                Modifier
                                                    .align(Alignment.TopEnd)
                                                    .width(side)
                                                    .padding(horizontal = 16.dp),
                                            ) {
                                                for (h in elementSketches) {
                                                    SketchStrip(highlight = h, onClick = { userHighlights?.onTap?.invoke(h) })
                                                }
                                            }
                                        }
                                    }
                                } else if (elementSketches.isEmpty()) {
                                    LinearElementContent(
                                        linearElement = element,
                                        idToIndex = articleContent.idToIndex,
                                        allowHorizontalScroll = true,
                                        onLinkClick = onLinkClick,
                                        modifier = Modifier.width(readerWidth),
                                    )
                                } else {
                                    // No margin: on a phone a small Sketch chip at the paragraph's end,
                                    // otherwise the strip right after the paragraph
                                    val phone = LocalConfiguration.current.smallestScreenWidthDp < 600
                                    Column(Modifier.width(readerWidth)) {
                                        LinearElementContent(
                                            linearElement = element,
                                            idToIndex = articleContent.idToIndex,
                                            allowHorizontalScroll = true,
                                            onLinkClick = onLinkClick,
                                            modifier = Modifier.fillMaxWidth(),
                                        )
                                        for (h in elementSketches) {
                                            if (phone) {
                                                SketchChip(highlight = h, onClick = { userHighlights?.onTap?.invoke(h) }, modifier = Modifier.align(Alignment.End))
                                            } else {
                                                SketchStrip(highlight = h, onClick = { userHighlights?.onTap?.invoke(h) })
                                            }
                                        }
                                    }
                                }
                                // Comments on highlights in this paragraph, under it, without a tap
                                if (elementComments.isNotEmpty() && userHighlights != null) {
                                    ParagraphComments(
                                        comments = elementComments,
                                        numbers = commentNumbers,
                                        shown = userHighlights.showComments,
                                        onOpen = { userHighlights.onTap(it) },
                                        modifier = Modifier.width(readerWidth),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun LinearElementContent(
    linearElement: LinearElement,
    allowHorizontalScroll: Boolean,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    when (linearElement) {
//        is LinearList ->
//            LinearListContent(
//                linearList = linearElement,
//                allowHorizontalScroll = allowHorizontalScroll,
//                onLinkClick = onLinkClick,
//                modifier = modifier,
//                idToIndex = idToIndex,
//            )
        is LinearListItem ->
            LinearListItemContent(
                listItem = linearElement,
                allowHorizontalScroll = allowHorizontalScroll,
                onLinkClick = onLinkClick,
                modifier = modifier,
                idToIndex = idToIndex,
            )

        is LinearImage ->
            LinearImageContent(
                linearImage = linearElement,
                onLinkClick = onLinkClick,
                modifier = modifier,
                idToIndex = idToIndex,
            )

        is LinearBlockQuote -> {
            LinearBlockQuoteContent(
                blockQuote = linearElement,
                onLinkClick = onLinkClick,
                modifier = modifier,
                idToIndex = idToIndex,
            )
        }

        is LinearText ->
            when (linearElement.blockStyle) {
                LinearTextBlockStyle.TEXT -> {
                    LinearTextContent(
                        linearText = linearElement,
                        onLinkClick = onLinkClick,
                        idToIndex = idToIndex,
                        modifier = modifier,
                    )
                }

                LinearTextBlockStyle.PRE_FORMATTED -> {
//                    PreFormattedBlock(
                    CodeBlock(
                        linearText = linearElement,
                        allowHorizontalScroll = allowHorizontalScroll,
                        onLinkClick = onLinkClick,
                        modifier = modifier,
                        idToIndex = idToIndex,
                    )
                }

                LinearTextBlockStyle.CODE_BLOCK -> {
                    CodeBlock(
                        linearText = linearElement,
                        allowHorizontalScroll = allowHorizontalScroll,
                        onLinkClick = onLinkClick,
                        modifier = modifier,
                        idToIndex = idToIndex,
                    )
                }
            }

        is LinearTable ->
            LinearTableContent(
                linearTable = linearElement,
                allowHorizontalScroll = allowHorizontalScroll,
                onLinkClick = onLinkClick,
                modifier = modifier,
                idToIndex = idToIndex,
            )

        is LinearAudio ->
            LinearAudioContent(
                linearAudio = linearElement,
                onLinkClick = onLinkClick,
                modifier = modifier,
            )

        is LinearVideo ->
            LinearVideoContent(
                linearVideo = linearElement,
                onLinkClick = onLinkClick,
                modifier = modifier,
            )
    }
}

@Composable
fun LinearAudioContent(
    linearAudio: LinearAudio,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        DisableSelection {
            ProvideScaledText(
                style =
                    MaterialTheme.typography.bodyLarge.merge(
                        LinkTextStyle(),
                    ),
            ) {
                Text(
                    text = stringResource(R.string.touch_to_play_audio),
                    modifier =
                        Modifier.clickable {
                            onLinkClick(linearAudio.firstSource.uri, null)
                        },
                )
            }
        }
    }
}

@Composable
fun LinearVideoContent(
    linearVideo: LinearVideo,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    // YouTube videos in an article's text play right here, in YouTube's player, like the web app
    val youtubeId =
        remember(linearVideo) {
            youtubeVideoId(linearVideo.firstSource.uri) ?: youtubeVideoId(linearVideo.firstSource.link)
        }
    if (youtubeId != null) {
        YouTubeVideoBlock(
            videoId = youtubeId,
            articleKey = "",
            title = stringResource(R.string.touch_to_play_video),
            modifier = modifier,
        )
        return
    }
    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        DisableSelection {
            if (linearVideo.imageThumbnail != null) {
                BoxWithConstraints(
                    contentAlignment = Alignment.Center,
                    modifier =
                        Modifier
                            .clip(RectangleShape)
                            .clickable {
                                linearVideo.firstSource.link.let { onLinkClick(it, null) }
                            }.fillMaxWidth(),
                ) {
                    val maxImageWidth by rememberMaxImageWidth()
                    val pixelDensity = LocalDensity.current.density

                    val imageWidth: Int =
                        remember(linearVideo.firstSource) {
                            when {
                                linearVideo.firstSource.widthPx != null -> linearVideo.firstSource.widthPx!!
                                else -> maxImageWidth
                            }
                        }
                    val imageHeight: Int =
                        remember(linearVideo.firstSource) {
                            when {
                                linearVideo.firstSource.heightPx != null -> linearVideo.firstSource.heightPx!!
                                else -> imageWidth
                            }
                        }
                    val dimens = LocalDimens.current

                    val contentScale =
                        remember(pixelDensity, dimens.hasImageAspectRatioInReader) {
                            if (dimens.hasImageAspectRatioInReader) {
                                RestrainedFitScaling(pixelDensity)
                            } else {
                                RestrainedFillWidthScaling(pixelDensity)
                            }
                        }

                    AsyncImage(
                        model =
                            ImageRequest
                                .Builder(LocalContext.current)
                                .data(linearVideo.imageThumbnail)
                                .scale(Scale.FIT)
                                // DO NOT use the actualSize parameter here
                                .size(Size(imageWidth, imageHeight))
                                // If image is larger than requested size, scale down
                                // But if image is smaller, don't scale up
                                // Note that this is the pixels, not how it is scaled inside the ImageView
                                .precision(Precision.INEXACT)
                                .build(),
                        contentDescription = stringResource(R.string.touch_to_play_video),
                        placeholder =
                            rememberTintedVectorPainter(
                                Icons.Outlined.PlayCircleOutline,
                            ),
                        error = rememberTintedVectorPainter(Icons.Outlined.ErrorOutline),
                        contentScale = contentScale,
                        modifier =
                            Modifier
                                .widthIn(max = maxWidth)
                                .fillMaxWidth(),
                    )
                }
            }

            ProvideScaledText(
                style =
                    MaterialTheme.typography.bodyLarge.merge(
                        LinkTextStyle(),
                    ),
            ) {
                Text(
                    text = stringResource(R.string.touch_to_play_video),
                    modifier =
                        Modifier.clickable {
                            onLinkClick(linearVideo.firstSource.link, null)
                        },
                )
            }
        }
    }
}

@Composable
fun LinearListContent(
    linearList: LinearList,
    allowHorizontalScroll: Boolean,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier,
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.Start,
    ) {
        linearList.items.forEachIndexed { itemIndex, item ->
            LinearListItemContent(
                listItem = item,
                allowHorizontalScroll = allowHorizontalScroll,
                idToIndex = idToIndex,
                onLinkClick = onLinkClick,
            )
        }
    }
}

@Composable
fun LinearListItemContent(
    listItem: LinearListItem,
    allowHorizontalScroll: Boolean,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier,
    ) {
        // List item indicator here
        if (listItem.orderedIndex != null) {
            Text("${listItem.orderedIndex}.")
        } else {
            Text("•")
        }

        // Then the item content
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.Start,
        ) {
            listItem.content.forEach { element ->
                LinearElementContent(
                    linearElement = element,
                    allowHorizontalScroll = allowHorizontalScroll,
                    onLinkClick = onLinkClick,
                    idToIndex = idToIndex,
                )
            }
        }
    }
}

@Composable
fun LinearImageContent(
    linearImage: LinearImage,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (linearImage.sources.isEmpty()) {
        return
    }

    val dimens = LocalDimens.current
    val viewerImage =
        linearImage.getViewerImageSource()
            ?: return
    val openImage =
        rememberImageViewer(
            imageUrl = viewerImage.imgUri,
            description = linearImage.caption?.text,
            onOpenLink =
                linearImage.link?.let { link ->
                    {
                        val hashSplit = link.split("#")
                        val index =
                            when {
                                hashSplit.size > 1 -> idToIndex[hashSplit.last()]
                                else -> null
                            }
                        onLinkClick(link, index)
                    }
                },
        )
    Column(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = modifier,
    ) {
        DisableSelection {
            BoxWithConstraints(
                contentAlignment = Alignment.Center,
                modifier =
                    Modifier
                        .clip(RectangleShape)
                        .clickable(
                            onClickLabel = stringResource(R.string.view_image),
                            onClick = openImage,
                        ).fillMaxWidth(),
            ) {
                val maxImageWidth by rememberMaxImageWidth()
                val pixelDensity = LocalDensity.current.density
                val bestImage =
                    remember {
                        linearImage.getBestImageForMaxSize(
                            pixelDensity = pixelDensity,
                            maxWidth = maxImageWidth,
                        )
                    } ?: return@BoxWithConstraints

                val imageWidth: Int =
                    remember(bestImage) {
                        when {
                            bestImage.pixelDensity != null -> maxImageWidth
                            bestImage.screenWidth != null -> bestImage.screenWidth
                            bestImage.widthPx != null -> bestImage.widthPx
                            else -> maxImageWidth
                        }
                    }
                val imageHeight: Int? =
                    remember(bestImage) {
                        when {
                            bestImage.heightPx != null -> bestImage.heightPx
                            else -> null
                        }
                    }

                WithTooltipIfNotBlank(tooltip = linearImage.caption?.text ?: "") {
                    val contentScale =
                        remember(pixelDensity, dimens.hasImageAspectRatioInReader) {
                            if (dimens.hasImageAspectRatioInReader) {
                                RestrainedFitScaling(pixelDensity)
                            } else {
                                RestrainedFillWidthScaling(pixelDensity)
                            }
                        }

                    AsyncImage(
                        model =
                            ImageRequest
                                .Builder(LocalContext.current)
                                .data(bestImage.imgUri)
                                .scale(Scale.FIT)
                                // DO NOT use the actualSize parameter here
                                .size(Size(imageWidth, imageHeight ?: imageWidth))
                                // If image is larger than requested size, scale down
                                // But if image is smaller, don't scale up
                                // Note that this is the pixels, not how it is scaled inside the ImageView
                                .precision(Precision.INEXACT)
                                .build(),
                        contentDescription = linearImage.caption?.text,
                        placeholder =
                            rememberTintedVectorPainter(
                                Icons.Outlined.Terrain,
                            ),
                        error = rememberTintedVectorPainter(Icons.Outlined.ErrorOutline),
                        contentScale = contentScale,
                        modifier =
                            Modifier
                                .widthIn(max = maxWidth)
                                .fillMaxWidth(),
                    )
                }
            }
        }

        linearImage.caption?.let { caption ->
            ProvideTextStyle(
                LocalTextStyle.current.merge(
                    MaterialTheme.typography.labelMedium.merge(
                        TextStyle(color = MaterialTheme.colorScheme.onBackground),
                    ),
                ),
            ) {
                LinearTextContent(
                    linearText = caption,
                    idToIndex = idToIndex,
                    onLinkClick = onLinkClick,
                )
            }
        }
    }
}

private fun LinearImage.getBestImageForMaxSize(
    pixelDensity: Float,
    maxWidth: Int,
): LinearImageSource? =
    sources.minByOrNull { candidate ->
        val candidateSize =
            when {
                candidate.pixelDensity != null -> candidate.pixelDensity / pixelDensity
                candidate.screenWidth != null -> candidate.screenWidth / maxWidth.toFloat()
                candidate.widthPx != null -> candidate.widthPx / maxWidth.toFloat()
                // Assume it corresponds to 1x pixel density
                else -> 1.0f / pixelDensity
            }

        abs(candidateSize - 1.0f)
    }

@Composable
fun LinearTextContent(
    linearText: LinearText,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
    softWrap: Boolean = true,
) {
    ProvideScaledText {
        WithBidiDeterminedLayoutDirection(linearText.text) {
            val interactionSource = remember { MutableInteractionSource() }
            val original = linearText.toAnnotatedString(idToIndex = idToIndex, onLinkClick = onLinkClick)
            val range = LocalSpeechHighlights.current[linearText]
            val marks = LocalHighlightMarks.current[linearText].orEmpty()
            val dots = LocalCommentDots.current[linearText].orEmpty()
            val numbered = LocalCommentNumbers.current
            val dotMeasurer = rememberTextMeasurer()
            val paper = LocalPaperMode.current
            val userHighlights = LocalUserHighlights.current
            val density = LocalDensity.current
            val wordRange = LocalSpeechWordHighlights.current[linearText]
            val following = LocalSpeechFocusTarget.current
            val focusTarget = following?.takeIf { it.text === linearText }
            val bringIntoView = remember { BringIntoViewRequester() }
            var speechLines by remember { mutableStateOf<List<Pair<Int, Rect>>>(emptyList()) }
            var focusedRequest by remember { mutableStateOf<Triple<Long, IntRange, Rect>?>(null) }
            LaunchedEffect(focusTarget, speechLines) {
                val target = focusTarget ?: return@LaunchedEffect
                val bounds = (speechLines.firstOrNull { target.range.first < it.first } ?: speechLines.lastOrNull())?.second ?: return@LaunchedEffect
                val request = Triple(target.requestId, target.range, bounds)
                if (focusedRequest != request && original.isNotEmpty()) {
                    bringIntoView.bringIntoView(bounds)
                    focusedRequest = request
                }
            }
            // Auto scroll: keep the line with the spoken word in view, so long sentences and
            // speed reading keep moving instead of stopping at the sentence's first line
            val wordLine =
                if (following == null || wordRange == null || speechLines.isEmpty()) {
                    -1
                } else {
                    speechLines.indexOfFirst { wordRange.first < it.first }.let { if (it < 0) speechLines.lastIndex else it }
                }
            var followedLine by remember { mutableStateOf<Pair<Long, Int>?>(null) }
            LaunchedEffect(following?.requestId, wordLine) {
                val requestId = following?.requestId ?: return@LaunchedEffect
                val bounds = speechLines.getOrNull(wordLine)?.second ?: return@LaunchedEffect
                val key = requestId to wordLine
                if (followedLine != key && original.isNotEmpty()) {
                    bringIntoView.bringIntoView(bounds)
                    followedLine = key
                }
            }
            val highlightColor =
                com.nononsenseapps.feeder.ui.compose.readaloud.speechHighlightColor(
                    MaterialTheme.colorScheme.surface,
                    MaterialTheme.colorScheme.onSurface,
                    MaterialTheme.colorScheme.primary,
                )
            val wordBackground = MaterialTheme.colorScheme.primaryContainer
            val wordForeground = MaterialTheme.colorScheme.onPrimaryContainer
            // The word tapped to offer "Read from here"
            var tappedWord by remember(linearText) { mutableStateOf<IntRange?>(null) }
            // Bold word starts; code keeps its own look
            val fastReading = LocalFastReading.current && linearText.blockStyle == LinearTextBlockStyle.TEXT
            val fastReadingRanges =
                remember(linearText, fastReading) {
                    if (fastReading) fastReadingRanges(linearText.text) else emptyList()
                }
            val annotatedString =
                remember(original, range, wordRange, highlightColor, wordBackground, wordForeground, tappedWord, fastReadingRanges, marks) {
                    if (range == null && wordRange == null && tappedWord == null && fastReadingRanges.isEmpty() && marks.isEmpty()) {
                        original
                    } else {
                        AnnotatedString
                            .Builder(original)
                            .apply {
                                // Highlights first, so reading aloud shows on top of them
                                marks.forEach {
                                    if (it.range.first < original.length) {
                                        addStyle(
                                            SpanStyle(background = it.color.background(), color = HighlightTextColor),
                                            it.range.first,
                                            (it.range.last + 1).coerceAtMost(original.length),
                                        )
                                    }
                                }
                                fastReadingRanges.forEach {
                                    if (it.last < original.length) {
                                        addStyle(SpanStyle(fontWeight = FontWeight.Bold), it.first, it.last + 1)
                                    }
                                }
                                range?.let { addStyle(SpanStyle(background = highlightColor), it.first, (it.last + 1).coerceAtMost(original.length)) }
                                // The spoken word stands out on top of its sentence, as in Speechify
                                wordRange?.let {
                                    addStyle(
                                        SpanStyle(background = wordBackground, color = wordForeground),
                                        it.first,
                                        (it.last + 1).coerceAtMost(original.length),
                                    )
                                }
                                tappedWord?.let {
                                    addStyle(
                                        SpanStyle(background = TAPPED_WORD_BACKGROUND, color = TAPPED_WORD_FOREGROUND),
                                        it.first,
                                        (it.last + 1).coerceAtMost(original.length),
                                    )
                                }
                            }.toAnnotatedString()
                    }
                }
            val typographySettings = LocalTypographySettings.current
            val tapHandler = LocalReadAloudTapHandler.current
            // Not state: reading the layout on tap must not cause recomposition
            val layoutHolder = remember { arrayOfNulls<TextLayoutResult>(1) }
            val onTextTap by rememberUpdatedState { position: Offset ->
                val layout = layoutHolder[0]
                val handler = tapHandler
                // Tapping a highlight opens it (color, note, share, delete)
                val tappedMark =
                    layout?.let { l ->
                        val offset = l.getOffsetForPosition(position)
                        marks.lastOrNull { offset in it.range }
                    }
                val tappedHighlight = tappedMark?.let { m -> userHighlights?.list?.firstOrNull { it.id == m.id } }
                if (tappedHighlight != null && handler?.isReading != true) {
                    userHighlights?.onTap?.invoke(tappedHighlight)
                } else if (layout != null && handler != null) {
                    val offset = layout.getOffsetForPosition(position)
                    if (handler.isReading) {
                        handler.onReadFrom(linearText, offset)
                    } else {
                        // The layout's word boundaries understand languages written without spaces
                        val boundary = layout.getWordBoundary(offset.coerceAtMost((linearText.text.length - 1).coerceAtLeast(0)))
                        val layoutWord = boundary.start until boundary.end
                        tappedWord =
                            if (!layoutWord.isEmpty() && linearText.text.substring(boundary.start, boundary.end).any { it.isLetterOrDigit() }) {
                                layoutWord
                            } else {
                                wordRangeAt(linearText.text, offset)
                            }
                    }
                }
            }

            Box(
                modifier = modifier,
                propagateMinConstraints = true,
            ) {
                Text(
                    text = annotatedString,
                    onTextLayout = { layout ->
                        layoutHolder[0] = layout
                        // Link listeners are recreated during composition. Retain geometry only,
                        // so changing listener identities cannot trigger a layout feedback loop.
                        speechLines =
                            List(layout.lineCount) { line ->
                                layout.getLineEnd(line) to Rect(0f, layout.getLineTop(line), layout.size.width.toFloat(), layout.getLineBottom(line))
                            }
                    },
                    softWrap = softWrap,
                    textAlign =
                        if (typographySettings.justifyText) {
                            TextAlign.Justify
                        } else {
                            null
                        },
                    modifier =
                        Modifier
                            .bringIntoViewRequester(bringIntoView)
                            .indication(interactionSource, LocalIndication.current)
                            .focusableInNonTouchMode(interactionSource = interactionSource)
                            .then(
                                if (tapHandler == null && marks.isEmpty()) {
                                    Modifier
                                } else {
                                    Modifier.readAloudTap { onTextTap(it) }
                                },
                            ).then(
                                if (dots.isEmpty() && marks.none { it.id in numbered }) {
                                    Modifier
                                } else {
                                    Modifier.drawWithContent {
                                        drawContent()
                                        layoutHolder[0]?.let { drawCommentMarks(it, marks, numbered, dots, dotMeasurer, paper) }
                                    }
                                },
                            ),
                )
                tappedWord?.let { word ->
                    val layout = layoutHolder[0]
                    if (layout != null && word.last < layout.layoutInput.text.length) {
                        val first = layout.getBoundingBox(word.first)
                        val last = layout.getBoundingBox(word.last)
                        val wordBounds = if (first.top == last.top) Rect(first.left, first.top, last.right, first.bottom) else first
                        ReadFromHerePill(
                            wordBounds = wordBounds,
                            onReadFromHere = {
                                tappedWord = null
                                tapHandler?.onReadFrom(linearText, word.first)
                            },
                            onDismiss = { tappedWord = null },
                        )
                    }
                }
            }
        }
    }
}

// Amber like a marker pen, readable with dark text in both light and dark themes
private val TAPPED_WORD_BACKGROUND = Color(0xFFFFD970)
private val TAPPED_WORD_FOREGROUND = Color(0xFF1B1B1F)

/** A small floating pill above the tapped word, offering to start reading aloud there. */
@Composable
private fun ReadFromHerePill(
    wordBounds: Rect,
    onReadFromHere: () -> Unit,
    onDismiss: () -> Unit,
) {
    val gap = with(LocalDensity.current) { 10.dp.roundToPx() }
    val positionProvider =
        remember(wordBounds, gap) {
            object : PopupPositionProvider {
                override fun calculatePosition(
                    anchorBounds: IntRect,
                    windowSize: IntSize,
                    layoutDirection: LayoutDirection,
                    popupContentSize: IntSize,
                ): IntOffset {
                    val centerX = anchorBounds.left + wordBounds.center.x
                    val x = (centerX - popupContentSize.width / 2f).toInt().coerceIn(0, (windowSize.width - popupContentSize.width).coerceAtLeast(0))
                    val above = anchorBounds.top + wordBounds.top.toInt() - popupContentSize.height - gap
                    // Below the word when there is no room above it
                    val y = if (above >= 0) above else anchorBounds.top + wordBounds.bottom.toInt() + gap
                    return IntOffset(x, y)
                }
            }
        }
    Popup(
        popupPositionProvider = positionProvider,
        onDismissRequest = onDismiss,
        properties = PopupProperties(focusable = true),
    ) {
        Surface(
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.inverseSurface,
            contentColor = MaterialTheme.colorScheme.inverseOnSurface,
            shadowElevation = 6.dp,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(4.dp),
            ) {
                Button(
                    onClick = onReadFromHere,
                    colors =
                        ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.surface,
                            contentColor = MaterialTheme.colorScheme.onSurface,
                        ),
                    contentPadding = PaddingValues(start = 12.dp, end = 16.dp),
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = null)
                    Spacer(Modifier.width(8.dp))
                    Text(text = stringResource(R.string.read_aloud_from_here))
                }
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Default.Close, contentDescription = stringResource(android.R.string.cancel))
                }
            }
        }
    }
}

/**
 * Reports a plain tap without consuming the press, so text selection, scrolling and
 * links (which consume their own taps first) keep working.
 */
private fun Modifier.readAloudTap(onTap: (Offset) -> Unit): Modifier =
    pointerInput(Unit) {
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            val up = waitForUpOrCancellation() ?: return@awaitEachGesture
            if (up.uptimeMillis - down.uptimeMillis < viewConfiguration.longPressTimeoutMillis) {
                up.consume()
                onTap(up.position)
            }
        }
    }

@Composable
fun LinearBlockQuoteContent(
    blockQuote: LinearBlockQuote,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        color = MaterialTheme.colorScheme.surface,
        shape = MaterialTheme.shapes.medium,
        tonalElevation = 2.dp,
        modifier =
            modifier
                .padding(start = 8.dp),
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            horizontalAlignment = Alignment.Start,
            modifier = Modifier.padding(8.dp),
        ) {
            blockQuote.content
                .filterIsInstance<LinearText>()
                .forEach { element ->
                    ProvideTextStyle(
                        MaterialTheme.typography.bodyLarge.merge(
                            SpanStyle(
                                fontWeight = FontWeight.Light,
                            ),
                        ),
                    ) {
                        LinearTextContent(
                            linearText = element,
                            idToIndex = idToIndex,
                            onLinkClick = onLinkClick,
                        )
                    }
                }

            blockQuote.cite?.let { cite ->
                val annotatedText =
                    buildAnnotatedString {
                        withLink(
                            LinkAnnotation.Clickable(
                                tag = cite,
                                styles =
                                    TextLinkStyles(
                                        style =
                                            MaterialTheme.typography.bodySmall.toSpanStyle().merge(
                                                SpanStyle(
                                                    color = MaterialTheme.colorScheme.tertiary,
                                                    fontStyle = FontStyle.Italic,
                                                ),
                                            ),
                                    ),
                                linkInteractionListener = {
                                    val hashSplit = cite.split("#")
                                    val index =
                                        when {
                                            hashSplit.size > 1 -> idToIndex[hashSplit.last()]
                                            else -> null
                                        }
                                    onLinkClick(cite, index)
                                },
                            ),
                        ) {
                            append(cite)
                        }
                    }

                Text(
                    text = annotatedText,
                    modifier = Modifier.align(Alignment.End),
                )
            }
        }
    }
}

// @Composable
// fun PreFormattedBlock(
//    linearText: LinearText,
//    allowHorizontalScroll: Boolean,
//    modifier: Modifier = Modifier,
//    onLinkClick: (url: String, index: Int?) -> Unit,
// ) {
//    val scrollState = rememberScrollState()
//    val interactionSource =
//        remember { MutableInteractionSource() }
//    Surface(
//        color = MaterialTheme.colorScheme.surface,
//        shape = MaterialTheme.shapes.medium,
//        modifier =
//        modifier
//            .run {
//                if (allowHorizontalScroll) {
//                    horizontalScroll(scrollState)
//                } else {
//                    this
//                }
//            }
//            .indication(
//                interactionSource,
//                LocalIndication.current,
//            )
//            .focusableInNonTouchMode(interactionSource = interactionSource)
//    ) {
//        Box(modifier = Modifier.padding(all = 4.dp)) {
//            ProvideTextStyle(
//                MaterialTheme.typography.bodyLarge.merge(
//                    MaterialTheme.colorScheme.onSurface,
//                ),
//            ) {
//                LinearTextContent(
//                    linearText = linearText,
//                    onLinkClick = onLinkClick,
//                    softWrap = false,
//                )
//            }
//        }
//    }
// }

@Composable
fun CodeBlock(
    linearText: LinearText,
    allowHorizontalScroll: Boolean,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scrollState = rememberScrollState()
    val interactionSource =
        remember { MutableInteractionSource() }
    Box(
        modifier = modifier,
        contentAlignment = Alignment.TopStart,
    ) {
        Surface(
            color = CodeBlockBackground(),
            shape = MaterialTheme.shapes.medium,
            modifier =
                Modifier
                    .run {
                        if (allowHorizontalScroll) {
                            horizontalScroll(scrollState)
                        } else {
                            this
                        }
                    }.indication(
                        interactionSource,
                        LocalIndication.current,
                    ).focusableInNonTouchMode(interactionSource = interactionSource),
        ) {
            Box(
                contentAlignment = Alignment.TopStart,
                modifier = Modifier.padding(8.dp),
            ) {
                ProvideTextStyle(
                    MaterialTheme.typography.bodyLarge.merge(
                        OnCodeBlockBackground(),
                    ),
                ) {
                    LinearTextContent(
                        linearText = linearText,
                        idToIndex = idToIndex,
                        onLinkClick = onLinkClick,
                        softWrap = false,
                    )
                }
            }
        }
    }
}

@Composable
fun LinearTableContent(
    linearTable: LinearTable,
    allowHorizontalScroll: Boolean,
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val borderColor = MaterialTheme.colorScheme.outlineVariant
    Table(
        tableData = linearTable.toTableData(),
        modifier = modifier,
        allowHorizontalScroll = allowHorizontalScroll,
        content = { row, column ->
            Column(
                verticalArrangement = Arrangement.spacedBy(4.dp),
                horizontalAlignment = Alignment.Start,
                modifier =
                    Modifier
                        .background(
                            // if table contains image, don't color rows alternatively
                            if (row % 2 == 0 || linearTable.cells.values.any { cell -> cell.content.any { it is LinearImage } }) {
                                MaterialTheme.colorScheme.background
                            } else {
                                MaterialTheme.colorScheme.surfaceVariant
                            },
                        )
//                        .border(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        .drawWithContent {
                            drawContent()
//                            if (row < linearTable.rowCount - 1) {
//                                drawLine(
//                                    color = borderColor,
//                                    strokeWidth = 1.dp.toPx(),
//                                    start = Offset(0f, size.height),
//                                    end = Offset(size.width, size.height),
//                                )
//                            }
                            // As a side effect, only draws borders if more than one column which is good
                            if (column < linearTable.colCount - 1) {
                                drawLine(
                                    color = borderColor,
                                    strokeWidth = 1.dp.toPx(),
                                    start = Offset(size.width, 0f),
                                    end = Offset(size.width, size.height),
                                )
                            }
                        }.padding(4.dp),
            ) {
                val cellItem = linearTable.cellAt(row = row, col = column)
                cellItem?.let {
                    ProvideTextStyle(
                        value =
                            if (cellItem.type == LinearTableCellItemType.HEADER) {
                                MaterialTheme.typography.bodyLarge.merge(
                                    TextStyle(
                                        fontWeight = FontWeight.Bold,
                                        color =
                                            if (row % 2 == 0) {
                                                MaterialTheme.colorScheme.onBackground
                                            } else {
                                                MaterialTheme.colorScheme.onSurfaceVariant
                                            },
                                    ),
                                )
                            } else {
                                MaterialTheme.typography.bodyLarge.merge(
                                    TextStyle(
                                        color =
                                            if (row % 2 == 0) {
                                                MaterialTheme.colorScheme.onBackground
                                            } else {
                                                MaterialTheme.colorScheme.onSurface
                                            },
                                    ),
                                )
                            },
                    ) {
                        for (element in it.content) {
                            LinearElementContent(
                                linearElement = element,
                                allowHorizontalScroll = false,
                                onLinkClick = onLinkClick,
                                modifier = Modifier.fillMaxWidth(),
                                idToIndex = idToIndex,
                            )
                        }
                    }
                }
            }
        },
    )
}

val LinearElement.lazyListContentType: String
    get() =
        when (this) {
//            is LinearList -> "LinearList"
            is LinearListItem -> "LinearListItem"
            is LinearImage -> "LinearImage"
            is LinearText -> "LinearText"
            is LinearTable -> "LinearTable"
            is LinearBlockQuote -> "LinearBlockQuote"
            is LinearAudio -> "LinearAudio"
            is LinearVideo -> "LinearVideo"
        }

@Composable
fun LinearText.toAnnotatedString(
    idToIndex: Map<String, Int>,
    onLinkClick: (url: String, index: Int?) -> Unit,
): AnnotatedString {
    val builder = AnnotatedString.Builder()
    builder.append(text)
    annotations.forEach { annotation ->
        when (val data = annotation.data) {
            LinearTextAnnotationBold -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(fontWeight = FontWeight.Bold),
                )
            }

            is LinearTextAnnotationFont -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(fontFamily = data.face.asFontFamily(LocalTypographySettings.current)),
                )
            }

            LinearTextAnnotationH1,
            LinearTextAnnotationH2,
            LinearTextAnnotationH3,
            LinearTextAnnotationH4,
            LinearTextAnnotationH5,
            LinearTextAnnotationH6,
            -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = MaterialTheme.typography.headlineSmall.toSpanStyle(),
                )
            }

            LinearTextAnnotationItalic -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(fontStyle = FontStyle.Italic),
                )
            }

            is LinearTextAnnotationLink -> {
                builder.addLink(
                    clickable =
                        LinkAnnotation.Clickable(
                            tag = data.href,
                            styles =
                                TextLinkStyles(
                                    style = LinkTextStyle().toSpanStyle(),
                                ),
                            linkInteractionListener = {
                                // Looks like data.href=http://www.example.com/feed#footnote-1
                                val hashSplit = data.href.split("#")
                                val index =
                                    when {
                                        hashSplit.size > 1 -> idToIndex[hashSplit.last()]
                                        else -> null
                                    }
                                logDebug(LOG_TAG, "Link clicked: ${data.href}, index: $index")
                                onLinkClick(data.href, index)
                            },
                        ),
                    start = annotation.start,
                    end = annotation.endExclusive,
                )
            }

            LinearTextAnnotationMonospace -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(fontFamily = LocalTypographySettings.current.monoFontFamily),
                )
            }

            LinearTextAnnotationCode -> {
                // Code blocks are already styled on the block level
                if (blockStyle != LinearTextBlockStyle.CODE_BLOCK) {
                    builder.addStyle(
                        start = annotation.start,
                        end = annotation.endExclusive,
                        style = CodeInlineStyle(),
                    )
                }
            }

            LinearTextAnnotationSubscript -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(baselineShift = BaselineShift.Subscript),
                )
            }

            LinearTextAnnotationSuperscript -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(baselineShift = BaselineShift.Superscript),
                )
            }

            LinearTextAnnotationUnderline -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(textDecoration = TextDecoration.Underline),
                )
            }

            LinearTextAnnotationStrikethrough -> {
                builder.addStyle(
                    start = annotation.start,
                    end = annotation.endExclusive,
                    style = SpanStyle(textDecoration = TextDecoration.LineThrough),
                )
            }
        }
    }
    return builder.toAnnotatedString()
}

@Composable
private fun PreviewContent(element: LinearElement) {
    WithAllPreviewProviders {
        Surface {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.padding(8.dp),
            ) {
                LinearElementContent(
                    linearElement = element,
                    allowHorizontalScroll = true,
                    onLinkClick = { _, _ -> },
                    idToIndex = emptyMap(),
                )
            }
        }
    }
}

@Preview
@Composable
private fun PreviewTextElement() {
    val linearText =
        LinearText(
            ids = emptySet(),
            text = "Hello, world future!",
            blockStyle = LinearTextBlockStyle.TEXT,
            LinearTextAnnotation(
                data = LinearTextAnnotationStrikethrough,
                start = 7,
                end = 12,
            ),
            LinearTextAnnotation(
                data = LinearTextAnnotationUnderline,
                start = 14,
                end = 20,
            ),
        )

    PreviewContent(linearText)
}

@PreviewLightDark
@Composable
private fun PreviewBlockQuote() {
    val blockQuote =
        LinearBlockQuote(
            ids = emptySet(),
            cite = "https://example.com",
            content =
                listOf(
                    LinearText(
                        ids = emptySet(),
                        text = "This is a block quote",
                        blockStyle = LinearTextBlockStyle.TEXT,
                    ),
                ),
        )

    PreviewContent(blockQuote)
}

@PreviewLightDark
@Composable
private fun PreviewCodeBlock() {
    val codeBlock =
        LinearText(
            ids = emptySet(),
            text = "fun main() {\n    println(\"Hello, world!\")\n}",
            blockStyle = LinearTextBlockStyle.CODE_BLOCK,
        )

    PreviewContent(codeBlock)
}

@PreviewLightDark
@Composable
private fun PreviewPreFormatted() {
    val t = "This is pre-formatted text\n     with some indentation"
    val preFormatted =
        LinearText(
            ids = emptySet<String>(),
            text = t,
            blockStyle = LinearTextBlockStyle.CODE_BLOCK,
            LinearTextAnnotation(
                LinearTextAnnotationMonospace,
                start = 0,
                end = t.lastIndex,
            ),
        )

    PreviewContent(preFormatted)
}

@PreviewLightDark
@Composable
private fun PreviewLinearOrderedListContent() {
    PreviewContent(
        LinearListItem(
            ids = emptySet(),
            orderedIndex = 1,
            content =
                listOf(
                    LinearText(
                        ids = emptySet(),
                        text = "List Item 1",
                        blockStyle = LinearTextBlockStyle.TEXT,
                    ),
                ),
        ),
    )
}

@PreviewLightDark
@Composable
private fun PreviewLinearUnorderedListContent() {
    PreviewContent(
        LinearListItem(
            ids = emptySet(),
            orderedIndex = null,
            content =
                listOf(
                    LinearText(
                        ids = emptySet(),
                        text = "List Item 1",
                        blockStyle = LinearTextBlockStyle.TEXT,
                    ),
                ),
        ),
    )
}

@PreviewLightDark
@Composable
private fun PreviewLinearImageContent() {
    val linearImage =
        LinearImage(
            ids = emptySet(),
            sources =
                listOf(
                    LinearImageSource(
                        imgUri = "https://example.com/image.jpg",
                        widthPx = 200,
                        heightPx = 200,
                        pixelDensity = 1f,
                        screenWidth = 200,
                    ),
                ),
            caption =
                LinearText(
                    ids = emptySet(),
                    text = "This is an image caption",
                    blockStyle = LinearTextBlockStyle.TEXT,
                ),
            link = "https://example.com/image.jpg",
        )

    PreviewContent(linearImage)
}

@PreviewLightDark
@Composable
private fun PreviewLinearTableContent() {
    val linearTable =
        LinearTable(
            ids = emptySet(),
            rowCount = 2,
            colCount = 2,
            leftToRight = false,
            cells =
                listOf(
                    LinearTableCellItem(
                        type = LinearTableCellItemType.HEADER,
                        colSpan = 1,
                        rowSpan = 1,
                        content =
                            listOf(
                                LinearText(
                                    ids = emptySet(),
                                    text = "Cell 1",
                                    blockStyle = LinearTextBlockStyle.TEXT,
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        type = LinearTableCellItemType.DATA,
                        colSpan = 1,
                        rowSpan = 1,
                        content =
                            listOf(
                                LinearText(
                                    ids = emptySet(),
                                    text = "Cell 2",
                                    blockStyle = LinearTextBlockStyle.TEXT,
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        type = LinearTableCellItemType.HEADER,
                        colSpan = 1,
                        rowSpan = 1,
                        content =
                            listOf(
                                LinearText(
                                    ids = emptySet(),
                                    text = "Cell 3",
                                    blockStyle = LinearTextBlockStyle.TEXT,
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        type = LinearTableCellItemType.DATA,
                        colSpan = 1,
                        rowSpan = 1,
                        content =
                            listOf(
                                LinearText(
                                    ids = emptySet(),
                                    text = "Cell 4",
                                    blockStyle = LinearTextBlockStyle.TEXT,
                                ),
                            ),
                    ),
                ),
        )

    PreviewContent(linearTable)
}

@Preview
@Composable
private fun PreviewNestedTableContent() {
    val linearTable =
        LinearTable(
            ids = emptySet(),
            rowCount = 2,
            colCount = 2,
            leftToRight = false,
            cells =
                listOf(
                    LinearTableCellItem(
                        colSpan = 1,
                        rowSpan = 1,
                        type = LinearTableCellItemType.DATA,
                        content =
                            listOf(
                                LinearImage(
                                    ids = emptySet(),
                                    sources =
                                        listOf(
                                            LinearImageSource(
                                                imgUri = "https://example.com/image.jpg",
                                                widthPx = null,
                                                heightPx = null,
                                                pixelDensity = null,
                                                screenWidth = null,
                                            ),
                                        ),
                                    caption =
                                        LinearText(
                                            ids = emptySet(),
                                            text = "This is an image caption",
                                            blockStyle = LinearTextBlockStyle.TEXT,
                                        ),
                                    link = "https://example.com/image.jpg",
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        colSpan = 1,
                        rowSpan = 1,
                        type = LinearTableCellItemType.DATA,
                        content =
                            listOf(
                                LinearListItem(
                                    ids = emptySet(),
                                    orderedIndex = 1,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "List Item 1",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                                LinearListItem(
                                    ids = emptySet(),
                                    orderedIndex = 2,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "List Item 2",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                                LinearListItem(
                                    ids = emptySet(),
                                    orderedIndex = 3,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "List Item 3",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        colSpan = 1,
                        rowSpan = 1,
                        type = LinearTableCellItemType.DATA,
                        content =
                            listOf(
                                LinearText(
                                    ids = emptySet(),
                                    text = "fun main() {\n    println(\"Hello, world!\")\n}",
                                    blockStyle = LinearTextBlockStyle.CODE_BLOCK,
                                ),
                            ),
                    ),
                    LinearTableCellItem(
                        colSpan = 1,
                        rowSpan = 1,
                        type = LinearTableCellItemType.DATA,
                        content =
                            listOf(
                                LinearTable(
                                    ids = emptySet(),
                                    rowCount = 2,
                                    colCount = 2,
                                    leftToRight = false,
                                    cells =
                                        listOf(
                                            LinearTableCellItem(
                                                colSpan = 1,
                                                rowSpan = 1,
                                                type = LinearTableCellItemType.HEADER,
                                                content =
                                                    listOf(
                                                        LinearText(
                                                            ids = emptySet(),
                                                            text = "Cell 1",
                                                            blockStyle = LinearTextBlockStyle.TEXT,
                                                        ),
                                                    ),
                                            ),
                                            LinearTableCellItem(
                                                colSpan = 1,
                                                rowSpan = 1,
                                                type = LinearTableCellItemType.HEADER,
                                                content =
                                                    listOf(
                                                        LinearText(
                                                            ids = emptySet(),
                                                            text = "Cell 2",
                                                            blockStyle = LinearTextBlockStyle.TEXT,
                                                        ),
                                                    ),
                                            ),
                                            LinearTableCellItem(
                                                colSpan = 1,
                                                rowSpan = 1,
                                                type = LinearTableCellItemType.DATA,
                                                content =
                                                    listOf(
                                                        LinearText(
                                                            ids = emptySet(),
                                                            text = "Cell 3",
                                                            blockStyle = LinearTextBlockStyle.TEXT,
                                                        ),
                                                    ),
                                            ),
                                            LinearTableCellItem(
                                                colSpan = 1,
                                                rowSpan = 1,
                                                type = LinearTableCellItemType.DATA,
                                                content =
                                                    listOf(
                                                        LinearText(
                                                            ids = emptySet(),
                                                            text = "Cell 4",
                                                            blockStyle = LinearTextBlockStyle.TEXT,
                                                        ),
                                                    ),
                                            ),
                                        ),
                                ),
                            ),
                    ),
                ),
        )

    PreviewContent(element = linearTable)
}

@Preview
@Composable
private fun PreviewColSpanningTable() {
    val linearTable =
        LinearTable(
            ids = emptySet(),
            rowCount = 2,
            colCount = 2,
            cellsReal =
                ArrayMap<Coordinate, LinearTableCellItem>().apply {
                    putAll(
                        listOf(
                            Coordinate(row = 0, col = 0) to
                                LinearTableCellItem(
                                    type = LinearTableCellItemType.HEADER,
                                    colSpan = 2,
                                    rowSpan = 1,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "Header 1 and 2",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                            Coordinate(row = 1, col = 0) to
                                LinearTableCellItem(
                                    type = LinearTableCellItemType.DATA,
                                    colSpan = 1,
                                    rowSpan = 1,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "Cell 1",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                            Coordinate(row = 1, col = 1) to
                                LinearTableCellItem(
                                    type = LinearTableCellItemType.DATA,
                                    colSpan = 1,
                                    rowSpan = 1,
                                    content =
                                        listOf(
                                            LinearText(
                                                ids = emptySet(),
                                                text = "Cell 2",
                                                blockStyle = LinearTextBlockStyle.TEXT,
                                            ),
                                        ),
                                ),
                        ),
                    )
                },
        )

    PreviewContent(linearTable)
}

fun LinearTable.toTableData(): TableData =
    TableData.fromCells(
        cells =
            cells
                .asSequence()
                .filterNot { (_, cell) -> cell.isFiller }
                .map { (coord, cell) ->
                    TableCell(
                        row = coord.row,
                        column = coord.col,
                        colSpan =
                            if (cell.colSpan == 0) {
                                colCount - coord.col
                            } else {
                                cell.colSpan
                            },
                        rowSpan =
                            if (cell.rowSpan == 0) {
                                rowCount - coord.row
                            } else {
                                cell.rowSpan
                            },
                    )
                }.toList(),
    )

// Prefer declared resolutions over an unknown fallback when opening the dedicated viewer.
internal fun LinearImage.getViewerImageSource(): LinearImageSource? {
    val sized = sources.filter { it.widthPx != null || it.screenWidth != null }
    if (sized.isNotEmpty()) {
        return sized.minByOrNull { abs((it.widthPx ?: it.screenWidth!!).toFloat() / 2500f - 1f) }
    }
    return sources.maxByOrNull { it.pixelDensity ?: 1f }
}


/** Narrowest right margin that holds sketches beside the text. */
private val MARGIN_MIN = 160.dp
private val MIN_COLUMN = 520.dp

/** The paragraph text a margin sketch beside this element is tied to. */
private fun LinearElement.firstText(): String? {
    var out: String? = null
    visitTexts { if (out == null && it.text.isNotBlank()) out = it.text.trim() }
    return out
}

/**
 * The empty margin beside a paragraph: a pen (or mouse) tap there starts a sketch for it. Fingers
 * pass through, so scrolling and stray taps in the margin do nothing.
 */
@Composable
private fun MarginPenSpot(
    onPen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val currentOnPen by rememberUpdatedState(onPen)
    Box(
        modifier.pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                if (down.type != PointerType.Stylus && down.type != PointerType.Mouse) return@awaitEachGesture
                val up = waitForUpOrCancellation() ?: return@awaitEachGesture
                up.consume()
                currentOnPen()
            }
        },
    )
}

/**
 * Highlights with a comment: underlined in their colour, with the comment's number in a dot after
 * the last word (the card under the paragraph has the same number). Drawn over the text, so the
 * text and its offsets (read aloud, taps) stay as they are.
 */
private fun DrawScope.drawCommentMarks(
    layout: TextLayoutResult,
    marks: List<HighlightMark>,
    numbered: Map<String, Int>,
    dots: List<CommentDot>,
    measurer: TextMeasurer,
    paper: Boolean,
) {
    val length = layout.layoutInput.text.length
    if (length == 0) return
    val line = 2.dp.toPx()
    for (m in marks) {
        if (m.id !in numbered) continue
        val a = m.range.first.coerceIn(0, length - 1)
        val b = m.range.last.coerceIn(0, length - 1)
        val ink = if (paper) Color.Black else Color(m.color.mark)
        for (l in layout.getLineForOffset(a)..layout.getLineForOffset(b)) {
            val from = maxOf(a, layout.getLineStart(l))
            val to = minOf(b, layout.getLineEnd(l, visibleEnd = true) - 1)
            if (to < from) continue
            val left = minOf(layout.getBoundingBox(from).left, layout.getBoundingBox(to).left)
            val right = maxOf(layout.getBoundingBox(from).right, layout.getBoundingBox(to).right)
            val y = layout.getLineBaseline(l) + 3.dp.toPx()
            drawRect(ink, topLeft = Offset(left, y), size = androidx.compose.ui.geometry.Size(right - left, line))
        }
    }
    val h = 15.dp.toPx()
    for (d in dots) {
        val box = layout.getBoundingBox(d.end.coerceIn(0, length - 1))
        val label = measurer.measure(d.number.toString(), TextStyle(color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold))
        val w = maxOf(h, label.size.width + 6.dp.toPx())
        val topLeft = Offset(box.right + 1.dp.toPx(), box.top - 5.dp.toPx())
        drawRoundRect(if (paper) Color.Black else Color(d.color.mark), topLeft = topLeft, size = androidx.compose.ui.geometry.Size(w, h), cornerRadius = CornerRadius(h / 2))
        drawText(label, topLeft = Offset(topLeft.x + (w - label.size.width) / 2, topLeft.y + (h - label.size.height) / 2))
    }
}
