package com.nononsenseapps.feeder.ui.compose.feed

import android.content.Context
import android.text.format.DateFormat
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.Bookmark
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Headphones
import androidx.compose.material.icons.filled.SwapVert
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil3.compose.AsyncImage
import com.nononsenseapps.feeder.R
import com.nononsenseapps.feeder.archmodel.Repository
import com.nononsenseapps.feeder.model.ThumbnailImage
import com.nononsenseapps.feeder.model.playlists.ItemKind
import com.nononsenseapps.feeder.model.playlists.itemSeconds
import com.nononsenseapps.feeder.model.playlists.lengthText
import com.nononsenseapps.feeder.model.youtube.youtubeVideoId
import com.nononsenseapps.feeder.ui.compose.feedarticle.FeedListShow
import com.nononsenseapps.feeder.ui.compose.feedarticle.YouTubeVideoBlock
import com.nononsenseapps.feeder.ui.compose.home.initials
import com.nononsenseapps.feeder.ui.compose.home.tileColors
import com.nononsenseapps.feeder.ui.compose.html.ColumnArticleContent
import com.nononsenseapps.feeder.ui.compose.item.PodcastMediaBlock
import com.nononsenseapps.feeder.ui.compose.item.label
import com.nononsenseapps.feeder.ui.compose.item.percentPlayedLabel
import com.nononsenseapps.feeder.ui.compose.item.rememberItemProgress
import com.nononsenseapps.feeder.ui.compose.navigation.FeedsView
import com.nononsenseapps.feeder.ui.compose.navigation.HideMainBar
import com.nononsenseapps.feeder.ui.compose.navigation.LocalMainNav
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechFollowViewport
import com.nononsenseapps.feeder.ui.compose.readaloud.SpeechHighlight
import com.nononsenseapps.feeder.ui.compose.theme.FeederTokens
import com.nononsenseapps.feeder.ui.compose.theme.LocalPaperMode
import com.nononsenseapps.feeder.ui.compose.theme.SwipeToMarkReadColor
import com.nononsenseapps.feeder.ui.compose.theme.SwipeToSaveColor
import com.nononsenseapps.feeder.ui.compose.utils.KeepScreenOn
import com.nononsenseapps.feeder.ui.compose.utils.ProvideScaledText
import com.nononsenseapps.feeder.util.ActivityLauncher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import org.kodein.di.compose.LocalDI
import org.kodein.di.instance
import java.util.Date
import java.util.UUID
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

private const val CATCH_UP_PREFS = "feeder_catch_up"
private const val PREF_HINT_SEEN = "hint_seen"
private const val HINT_DP = 72f

private const val SETTLE_MS = 360
private const val FLY_OFF_MS = 440
private val SettleEasing = CubicBezierEasing(0.2f, 0.8f, 0.2f, 1f)
private val FlyOffEasing = CubicBezierEasing(0.3f, 0.5f, 0.3f, 1f)

// Smaller pictures look bad across a whole card
private const val MIN_HERO_WIDTH = 300
private const val MIN_HERO_HEIGHT = 150

private val MaxStackWidth = 680.dp
private val ButtonHeight = 52.dp

private fun ThumbnailImage.isLargeEnoughForHero(): Boolean = (width ?: MIN_HERO_WIDTH) >= MIN_HERO_WIDTH && (height ?: MIN_HERO_HEIGHT) >= MIN_HERO_HEIGHT

/**
 * Catch up: the unread articles of a list as a stack of cards, after the Catch up view in Microsoft
 * Teams. A card holds the whole article and scrolls; swiping it right saves it, left marks it read,
 * and the two buttons below do the same. Nothing else marks a card read.
 *
 * [load] gives the list's items (the read ones are left out), [onExit] closes it.
 */
@Composable
fun CatchUp(
    load: suspend () -> List<FeedListItem>,
    backLabel: String,
    onExit: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: CatchUpViewModel = catchUpViewModel(),
) {
    HideMainBar()
    KeepScreenOn()
    val di = LocalDI.current
    val context = LocalContext.current
    val session by viewModel.session.collectAsState()
    val exit by rememberUpdatedState(onExit)
    val opening = rememberSaveable { UUID.randomUUID().toString() }
    LaunchedEffect(viewModel, opening) {
        viewModel.start(opening, load) {
            android.widget.Toast
                .makeText(context, R.string.catch_up_nothing_unread, android.widget.Toast.LENGTH_SHORT)
                .show()
            exit()
        }
    }
    val close: () -> Unit = {
        viewModel.close()
        onExit()
    }
    // Not a stack left over from before, not even for the first frame
    val current = session?.takeIf { it.opening == opening }
    if (current == null) {
        BackHandler(onBack = close)
        Box(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background))
        return
    }
    val repository: Repository by di.instance()
    val nav = LocalMainNav.current
    CatchUpScreen(
        session = current,
        viewModel = viewModel,
        backLabel = backLabel,
        onExit = close,
        onSavedClick = {
            close()
            // Saved is Latest with the Show switch on Saved
            repository.setFeedListShow(FeedListShow.SAVED)
            nav.showFeedsView(FeedsView.LATEST)
        },
        modifier = modifier,
    )
}

@Composable
private fun catchUpViewModel(): CatchUpViewModel {
    val di = LocalDI.current
    return viewModel(factory = remember(di) { viewModelFactory { initializer { CatchUpViewModel(di) } } })
}

/** Where a card is: [x] sideways in pixels, [depth] down the stack (0 on top). */
@Stable
private class CardMotion(
    x: Float,
    depth: Float,
) {
    var x by mutableFloatStateOf(x)
    var depth by mutableFloatStateOf(depth)

    // How much of its swipe colour shows once it is decided; Undo takes it away with the card
    var flying: CatchUpDecision? by mutableStateOf(null)
    private var xJob: Job? = null
    private var depthJob: Job? = null

    fun hold() {
        xJob?.cancel()
    }

    fun moveTo(
        target: Float,
        scope: CoroutineScope,
        still: Boolean,
        millis: Int,
        easing: Easing,
        onEnd: () -> Unit = {},
    ) {
        xJob?.cancel()
        if (still) {
            x = target
            onEnd()
            return
        }
        xJob =
            scope.launch {
                animate(initialValue = x, targetValue = target, animationSpec = tween(millis, easing = easing)) { value, _ -> x = value }
                onEnd()
            }
    }

    fun sinkTo(
        target: Float,
        scope: CoroutineScope,
        still: Boolean,
    ) {
        depthJob?.cancel()
        if (still) {
            depth = target
            return
        }
        depthJob =
            scope.launch {
                animate(initialValue = depth, targetValue = target, animationSpec = tween(SETTLE_MS, easing = SettleEasing)) { value, _ -> depth = value }
            }
    }
}

@Composable
private fun CatchUpScreen(
    session: CatchUpSession,
    viewModel: CatchUpViewModel,
    backLabel: String,
    onExit: () -> Unit,
    onSavedClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val state = session.state
    val pending = state.pending
    val total = state.order.size
    val done = pending.isEmpty()
    val top = pending.firstOrNull()?.let { session.items[it] }
    val paper = LocalPaperMode.current
    val context = LocalContext.current
    val resources = context.resources
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val density = LocalDensity.current.density
    // Far enough that a turned card is out of sight on any screen
    val flyOff = LocalConfiguration.current.screenWidthDp * density * 1.5f
    val speech by viewModel.speech.collectAsState(initial = null)

    var askLeave by rememberSaveable { mutableStateOf(false) }

    // Toast: short, above the buttons
    var toast by remember { mutableStateOf("") }
    var toastOn by remember { mutableStateOf(false) }
    val toastJob = remember { arrayOfNulls<Job>(1) }

    fun say(
        text: String,
        millis: Long = 1_600,
    ) {
        toastJob[0]?.cancel()
        toast = text
        toastOn = true
        toastJob[0] =
            scope.launch {
                delay(millis)
                toastOn = false
            }
    }

    // The cards drawn: the top three, one more waiting unseen, and the ones that just left (so they
    // can fly off, and fly back on Undo)
    val shown = pending.take(4)
    val leaving =
        state.steps
            .takeLast(2)
            .flatMap { it.take(3) }
            .filter { it in state.decided }
    val drawn = (shown + leaving).distinct()
    val motions = remember { HashMap<Long, CardMotion>() }
    for (id in drawn) {
        motions.getOrPut(id) {
            when (state.decided[id]) {
                CatchUpDecision.SAVE -> CardMotion(flyOff, 0f).apply { flying = CatchUpDecision.SAVE }
                CatchUpDecision.READ -> CardMotion(-flyOff, 0f).apply { flying = CatchUpDecision.READ }
                null -> CardMotion(0f, shown.indexOf(id).toFloat())
            }
        }
    }
    val topMotion = top?.let { motions[it.id] }
    var touched by remember { mutableStateOf(false) }

    // Cards take their new places after every decision and undo
    LaunchedEffect(state, paper) {
        motions.keys.retainAll(drawn.toSet())
        for (id in drawn) {
            val motion = motions[id] ?: continue
            when (val decision = state.decided[id]) {
                null -> {
                    if (motion.flying != null) {
                        motion.depth = 0f
                        motion.moveTo(0f, scope, paper, FLY_OFF_MS, SettleEasing) { motion.flying = null }
                    } else if (id != top?.id && motion.x != 0f) {
                        motion.moveTo(0f, scope, paper, SETTLE_MS, SettleEasing)
                    }
                    motion.sinkTo(shown.indexOf(id).toFloat(), scope, paper)
                }
                else -> {
                    motion.flying = decision
                    motion.moveTo(if (decision == CatchUpDecision.SAVE) flyOff else -flyOff, scope, paper, FLY_OFF_MS, FlyOffEasing)
                }
            }
        }
    }

    /** How far the top card is on its way to being decided, 0 to 1: the next one grows with it. */
    fun progressOf(motion: CardMotion?): Float = if (motion == null) 0f else min(1f, abs(motion.x) / density / SWIPE_THRESHOLD_DP)

    // The next card has grown with the drag: it goes on from there instead of jumping back
    fun keepRise() {
        val rise = progressOf(topMotion)
        for (id in shown.drop(1)) motions[id]?.let { it.depth = max(0f, it.depth - rise) }
    }

    val act: (CatchUpDecision) -> Unit = { decision ->
        if (top != null) {
            touched = true
            haptics.performHapticFeedback(HapticFeedbackType.Confirm)
            keepRise()
            viewModel.decide(listOf(top.id), decision)
            say(context.getString(if (decision == CatchUpDecision.SAVE) R.string.catch_up_saved_toast else R.string.catch_up_read_toast))
        }
    }
    val back: () -> Unit = { if (done) onExit() else askLeave = true }
    BackHandler(onBack = back)

    // First time only: the top card leans right, then left, to show it can be swiped
    val currentTop by rememberUpdatedState(topMotion)
    LaunchedEffect(Unit) {
        val prefs = context.getSharedPreferences(CATCH_UP_PREFS, Context.MODE_PRIVATE)
        if (paper || prefs.getBoolean(PREF_HINT_SEEN, false)) return@LaunchedEffect
        delay(500)
        say(context.getString(R.string.catch_up_hint), 3_000)
        delay(400)
        prefs.edit().putBoolean(PREF_HINT_SEEN, true).apply()
        for (dp in listOf(HINT_DP, -HINT_DP, 0f)) {
            if (touched) return@LaunchedEffect
            currentTop?.moveTo(dp * density, scope, still = false, millis = SETTLE_MS, easing = SettleEasing)
            delay(600)
        }
    }

    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .windowInsetsPadding(WindowInsets.safeDrawing),
    ) {
        CatchUpTopBar(
            left = pending.size,
            oldestFirst = state.oldestFirst,
            canUndo = state.steps.isNotEmpty(),
            onBack = back,
            onUndo = {
                touched = true
                viewModel.undo()
                say(context.getString(R.string.catch_up_undone_toast))
            },
            onToggleSort = {
                touched = true
                say(context.getString(if (state.oldestFirst) R.string.catch_up_newest_toast else R.string.catch_up_oldest_toast))
                viewModel.toggleSort()
            },
        )
        val progress by animateFloatAsState(
            targetValue = if (total == 0) 1f else (total - pending.size).toFloat() / total,
            animationSpec = if (paper) snap() else tween(340),
            label = "caughtUp",
        )
        LinearProgressIndicator(
            progress = { progress },
            drawStopIndicator = {},
            gapSize = 0.dp,
            // Outlines are black in Paper, as the line itself
            trackColor = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.16f),
            modifier =
                Modifier
                    .padding(horizontal = 20.dp)
                    .widthIn(max = MaxStackWidth)
                    .fillMaxWidth()
                    .height(3.dp),
        )

        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Box(
                modifier =
                    Modifier
                        .fillMaxHeight()
                        .padding(start = 12.dp, end = 12.dp, top = 14.dp, bottom = 16.dp)
                        .widthIn(max = MaxStackWidth)
                        .fillMaxWidth()
                        // Here and not on the card, which moves under the finger. Scrolling the
                        // article and sideways scrolling code or tables inside it come first
                        .draggable(
                            state = rememberDraggableState { delta -> topMotion?.let { it.x += delta } },
                            orientation = Orientation.Horizontal,
                            enabled = !done,
                            onDragStarted = {
                                touched = true
                                topMotion?.hold()
                            },
                            onDragStopped = { velocity ->
                                val motion = topMotion
                                if (motion != null) {
                                    val decision = catchUpDecisionOf(dx = motion.x / density, velocity = velocity / density / 1_000f)
                                    if (decision != null) {
                                        act(decision)
                                    } else {
                                        motion.moveTo(0f, scope, paper, SETTLE_MS, SettleEasing)
                                    }
                                }
                            },
                        ),
            ) {
                for (id in drawn) {
                    val item = session.items[id] ?: continue
                    val motion = motions[id] ?: continue
                    val decided = state.decided[id] != null
                    val place = shown.indexOf(id)
                    val active = !decided && place == 0
                    key(id) {
                        Box(
                            modifier =
                                Modifier
                                    .fillMaxSize()
                                    .padding(bottom = 28.dp)
                                    .zIndex(if (decided) 10f else 4f - place)
                                    .graphicsLayer {
                                        val depth = if (active || decided) motion.depth else max(0f, motion.depth - progressOf(topMotion))
                                        val turn = motion.x / density / 22f
                                        translationX = motion.x
                                        rotationZ = turn.coerceIn(-16f, 16f)
                                        transformOrigin = TransformOrigin(0.5f, 1f)
                                        val scale = 1f - 0.06f * min(depth, 2f)
                                        scaleX = scale
                                        scaleY = scale
                                        translationY = 16.dp.toPx() * min(depth, 2f)
                                        alpha =
                                            when {
                                                abs(motion.x) >= flyOff * 0.98f -> 0f
                                                depth <= 1f -> 1f
                                                // Fainter further back, gone past the third
                                                depth <= 2f -> if (paper) 1f else 1f - 0.5f * (depth - 1f)
                                                else -> (3f - depth).coerceIn(0f, 1f) * if (paper) 1f else 0.5f
                                            }
                                    }.then(if (active) Modifier else Modifier.clearAndSetSemantics { }),
                        ) {
                            CatchUpCardFace(
                                item = item,
                                firstText = { viewModel.cachedText(id) },
                                textFlow = { viewModel.textOf(item) },
                                onUserScroll = viewModel::stopFollowingSpeech,
                                active = active,
                                // The second and third are loaded before they come up
                                load = decided || place in 0..2,
                                speech = speech?.takeIf { active && it.itemId == id },
                                contentAlpha = {
                                    val depth = if (active || decided) 0f else max(0f, motion.depth - progressOf(topMotion))
                                    (1f - 0.65f * depth).coerceIn(0.2f, 1f)
                                },
                                swipe = { if (active || decided || motion.flying != null) motion.x else 0f },
                                onListen = {
                                    touched = true
                                    if (speech?.itemId == id) {
                                        viewModel.stopListening()
                                        say(context.getString(R.string.catch_up_stopped_toast))
                                    } else {
                                        viewModel.listen(item)
                                        say(context.getString(R.string.catch_up_reading_toast))
                                    }
                                },
                                onDecide = act,
                            )
                        }
                    }
                }
                androidx.compose.animation.AnimatedVisibility(
                    visible = done,
                    enter = if (paper) EnterTransition.None else fadeIn(tween(400, delayMillis = 200)),
                    exit = ExitTransition.None,
                ) {
                    CatchUpDone(
                        saved = state.saved,
                        read = state.read,
                        backLabel = backLabel,
                        onSavedClick = onSavedClick,
                        onExit = onExit,
                    )
                }
            }
            CatchUpToast(text = toast, visible = toastOn, modifier = Modifier.align(Alignment.BottomCenter))
        }

        // Kept in place when done, so the stack doesn't change size
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier =
                Modifier
                    .padding(start = 16.dp, end = 16.dp, bottom = 16.dp)
                    .widthIn(max = 560.dp)
                    .fillMaxWidth()
                    .heightIn(min = ButtonHeight),
        ) {
            if (!done) {
                OutlinedButton(onClick = { act(CatchUpDecision.READ) }, modifier = Modifier.weight(1f).heightIn(min = ButtonHeight)) {
                    ButtonLabel(Icons.Default.Check, stringResource(R.string.mark_as_read))
                }
                Button(onClick = { act(CatchUpDecision.SAVE) }, modifier = Modifier.weight(1f).heightIn(min = ButtonHeight)) {
                    ButtonLabel(Icons.Default.Bookmark, stringResource(R.string.action_save))
                }
            }
        }
    }

    if (askLeave && !done) {
        LeaveSheet(
            count = pending.size,
            onDismiss = { askLeave = false },
            onMarkRead = {
                askLeave = false
                touched = true
                keepRise()
                say(resources.getQuantityString(R.plurals.catch_up_marked_toast, pending.size, pending.size), 2_600)
                viewModel.decide(pending, CatchUpDecision.READ)
            },
            onLeave = {
                askLeave = false
                onExit()
            },
        )
    }
}

@Composable
private fun ButtonLabel(
    icon: ImageVector,
    text: String,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm)) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp))
        Text(text, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun CatchUpTopBar(
    left: Int,
    oldestFirst: Boolean,
    canUndo: Boolean,
    onBack: () -> Unit,
    onUndo: () -> Unit,
    onToggleSort: () -> Unit,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .widthIn(max = 720.dp)
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .padding(horizontal = 6.dp),
    ) {
        BarButton(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.go_back), onBack)
        // One button on this side, two on the other: keeps the title in the middle
        Spacer(Modifier.width(48.dp))
        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.weight(1f)) {
            Text(
                text = if (left == 0) stringResource(R.string.catch_up_done) else stringResource(R.string.catch_up_left, left),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
                modifier =
                    Modifier.semantics {
                        heading()
                        liveRegion = LiveRegionMode.Polite
                    },
            )
            Text(
                text = stringResource(if (oldestFirst) R.string.catch_up_oldest_first else R.string.catch_up_newest_first),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        BarButton(Icons.AutoMirrored.Filled.Undo, stringResource(R.string.undo), onUndo, enabled = canUndo)
        BarButton(
            Icons.Default.SwapVert,
            stringResource(if (oldestFirst) R.string.catch_up_show_newest_first else R.string.catch_up_show_oldest_first),
            onToggleSort,
            enabled = left > 0,
        )
    }
}

@Composable
private fun BarButton(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
) {
    PlainTooltipBox(tooltip = { Text(label) }) {
        IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(48.dp)) {
            Icon(icon, contentDescription = label, tint = if (enabled) MaterialTheme.colorScheme.onBackground else LocalContentColor.current)
        }
    }
}

@Composable
private fun CatchUpCardFace(
    item: FeedListItem,
    firstText: () -> CatchUpText?,
    textFlow: () -> Flow<CatchUpText>,
    onUserScroll: () -> Unit,
    active: Boolean,
    load: Boolean,
    speech: CatchUpSpeech?,
    contentAlpha: () -> Float,
    swipe: () -> Float,
    onListen: () -> Unit,
    onDecide: (CatchUpDecision) -> Unit,
) {
    val paper = LocalPaperMode.current
    val colors = MaterialTheme.colorScheme
    val density = LocalDensity.current.density
    val kind = item.kind
    val currentTextFlow by rememberUpdatedState(textFlow)
    val text by produceState(firstText(), item.id, load) {
        if (load) currentTextFlow().collect { value = it }
    }
    // Save and Mark as read from TalkBack's actions menu, on every stop of the card
    val saveLabel = stringResource(R.string.action_save)
    val readLabel = stringResource(R.string.mark_as_read)
    val decide by rememberUpdatedState(onDecide)
    val cardActions =
        remember(saveLabel, readLabel) {
            listOf(
                CustomAccessibilityAction(saveLabel) {
                    decide(CatchUpDecision.SAVE)
                    true
                },
                CustomAccessibilityAction(readLabel) {
                    decide(CatchUpDecision.READ)
                    true
                },
            )
        }
    Surface(
        shape = RoundedCornerShape(FeederTokens.Radius.xl),
        // White on the light grey, a step up from black in the dark
        color = if (colors.background.luminance() < 0.5f) colors.surfaceContainer else colors.surfaceContainerLowest,
        contentColor = colors.onSurface,
        border = BorderStroke(1.dp, colors.outlineVariant),
        shadowElevation = if (paper || !active) 0.dp else 6.dp,
        modifier = Modifier.fillMaxSize(),
    ) {
        Box {
            Column(Modifier.fillMaxSize().graphicsLayer { alpha = contentAlpha() }) {
                CardHeader(
                    item = item,
                    listening = speech != null,
                    onListen = if (kind == ItemKind.ARTICLE) onListen else null,
                    actions = cardActions,
                )
                HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.6f))
                SpeechFollowViewport(
                    centerSpeech = speech?.highlight?.followSpokenText == true,
                    onUserScroll = onUserScroll,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    CardBody(
                        item = item,
                        text = text,
                        active = active,
                        speech = speech?.highlight,
                        titleActions = cardActions,
                    )
                }
            }
            SwipeOverlay(CatchUpDecision.SAVE, saveLabel, distance = { max(0f, swipe()) / density })
            SwipeOverlay(CatchUpDecision.READ, readLabel, distance = { max(0f, -swipe()) / density })
        }
    }
}

@Composable
private fun CardHeader(
    item: FeedListItem,
    listening: Boolean,
    onListen: (() -> Unit)?,
    actions: List<CustomAccessibilityAction>,
) {
    val context = LocalContext.current
    val kind = item.kind
    val progress = rememberItemProgress(item.id, item.videoKey)
    val seconds =
        itemSeconds(
            kind = kind,
            wordCount = item.wordCount,
            enclosureDuration = item.enclosureDuration,
            positionLength = progress?.lengthSeconds,
        )
    val yesterday = stringResource(R.string.yesterday)
    val time = remember(item.primarySortTime, yesterday) { catchUpTime(item.primarySortTime, yesterday, { DateFormat.getTimeFormat(context).format(Date.from(it)) }) }
    val facts = listOfNotNull(time, percentPlayedLabel(kind, progress, seconds), lengthText(kind, seconds, progress)?.label()).joinToString(" · ")
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 60.dp)
                .padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.weight(1f).semantics(mergeDescendants = true) { customActions = actions },
        ) {
            FeedPicture(title = item.feedTitle, image = item.feedImageUrl?.toString())
            Column(Modifier.weight(1f)) {
                Text(
                    item.feedTitle,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    facts,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (listening) Equalizer(Modifier.padding(horizontal = 8.dp))
        if (onListen != null) {
            val label = stringResource(if (listening) R.string.catch_up_stop_reading else R.string.read_article)
            PlainTooltipBox(tooltip = { Text(label) }) {
                IconButton(
                    onClick = onListen,
                    colors =
                        if (listening) {
                            IconButtonDefaults.filledIconButtonColors()
                        } else {
                            IconButtonDefaults.iconButtonColors()
                        },
                    modifier = Modifier.size(48.dp),
                ) {
                    Icon(Icons.Default.Headphones, contentDescription = label)
                }
            }
        }
    }
}

/** The feed's picture, over its initials while it loads or when it has none. */
@Composable
private fun FeedPicture(
    title: String,
    image: String?,
) {
    val (bg, fg) = tileColors(title)
    Box(
        contentAlignment = Alignment.Center,
        modifier =
            Modifier
                .size(36.dp)
                .clip(CircleShape)
                .background(Color(bg))
                .clearAndSetSemantics { },
    ) {
        Text(initials(title), color = Color(fg), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelMedium)
        if (!image.isNullOrBlank()) {
            AsyncImage(model = image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
    }
}

/** Three bars going up and down while the card is read aloud; they stand still in Paper. */
@Composable
private fun Equalizer(modifier: Modifier = Modifier) {
    val color = MaterialTheme.colorScheme.primary
    val still = LocalPaperMode.current
    val transition = rememberInfiniteTransition(label = "equalizer")
    val bars =
        List(3) { i ->
            transition.animateFloat(
                initialValue = 0.35f,
                targetValue = 1f,
                animationSpec = infiniteRepeatable(tween(450), RepeatMode.Reverse, StartOffset(150 * i)),
                label = "bar$i",
            )
        }
    Canvas(modifier.size(width = 15.dp, height = 14.dp)) {
        val width = 3.dp.toPx()
        for (i in bars.indices) {
            val height = size.height * if (still) listOf(0.6f, 1f, 0.75f)[i] else bars[i].value
            drawRect(color, topLeft = Offset(i * 6.dp.toPx(), size.height - height), size = Size(width, height))
        }
    }
}

@Composable
private fun CardBody(
    item: FeedListItem,
    text: CatchUpText?,
    active: Boolean,
    speech: SpeechHighlight?,
    titleActions: List<CustomAccessibilityAction>,
) {
    val activityLauncher: ActivityLauncher by LocalDI.current.instance()
    val toolbarColor = MaterialTheme.colorScheme.surface.toArgb()
    val scope = rememberCoroutineScope()
    val scroll = rememberScrollState()
    val kind = item.kind
    val videoId = if (kind == ItemKind.YOUTUBE) youtubeVideoId(item.link) else null
    var pictureFailed by remember { mutableStateOf(false) }
    val hero = item.image?.takeIf { videoId == null && !pictureFailed && it.isLargeEnoughForHero() }?.url
    val article = remember(text?.article, hero) { text?.article?.withoutHero(hero) }
    val heroHeight = (LocalConfiguration.current.screenHeightDp * 0.26f).dp.coerceIn(132.dp, 260.dp)
    // Where each part of the article is, for links to a place in it
    val places = remember { HashMap<Int, Float>() }
    val viewportTop = remember { mutableFloatStateOf(0f) }
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .onGloballyPositioned { viewportTop.floatValue = it.positionInRoot().y }
                .verticalScroll(scroll, enabled = active),
    ) {
        if (hero != null) {
            AsyncImage(
                model = hero,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onError = { pictureFailed = true },
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .height(heroHeight)
                        .background(MaterialTheme.colorScheme.surfaceContainerHigh),
            )
        }
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 8.dp),
        ) {
            // Players only on the top card, so nothing loads or plays behind it
            if (videoId != null && active) {
                YouTubeVideoBlock(videoId = videoId, articleKey = item.videoKey, title = item.title, itemId = item.id, link = item.link, isBookmarked = item.bookmarked)
            }
            ProvideScaledText(MaterialTheme.typography.headlineSmall.copy(fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold)) {
                Text(
                    item.title.ifBlank { stringResource(R.string.catch_up_untitled) },
                    modifier =
                        Modifier.semantics {
                            heading()
                            customActions = titleActions
                        },
                )
            }
            if (kind == ItemKind.PODCAST && item.enclosureLink != null && active) {
                PodcastMediaBlock(
                    itemId = item.id,
                    link = item.enclosureLink,
                    lengthSeconds = item.enclosureDuration,
                    image = item.image?.url ?: item.feedImageUrl?.toString(),
                )
            }
            if (text?.loadingFullText == true) {
                Text(
                    stringResource(R.string.catch_up_loading_full_text),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (article != null) {
                ColumnArticleContent(
                    articleContent = article,
                    speechHighlight = speech,
                    isReadingAloud = speech != null,
                    onElementPosition = { index, y -> places[index] = y },
                    onLinkClick = { link, index ->
                        val place = index?.let { places[it] }
                        if (place != null) {
                            scope.launch { scroll.animateScrollTo((scroll.value + place - viewportTop.floatValue).toInt()) }
                        } else {
                            activityLauncher.openLink(link = link, toolbarColor = toolbarColor)
                        }
                    },
                )
            }
        }
        // Not while the rest of the text is still on its way
        if (text?.loadingFullText == false) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.sm),
                modifier =
                    Modifier
                        .padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 28.dp)
                        .fillMaxWidth()
                        .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(FeederTokens.Radius.lg))
                        .padding(FeederTokens.Space.lg)
                        .semantics(mergeDescendants = true) { customActions = titleActions },
            ) {
                Text(
                    stringResource(
                        when (kind) {
                            ItemKind.ARTICLE -> R.string.catch_up_end_article
                            ItemKind.PODCAST -> R.string.catch_up_end_podcast
                            ItemKind.YOUTUBE -> R.string.catch_up_end_video
                        },
                    ),
                    style = MaterialTheme.typography.labelLarge,
                )
                Text(
                    stringResource(R.string.catch_up_end_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

/**
 * What letting go would do: fades in over the card, and the ring fills up to the threshold.
 * [distance] is how far the card has gone this way, in dp.
 */
@Composable
private fun SwipeOverlay(
    decision: CatchUpDecision,
    label: String,
    distance: () -> Float,
) {
    val save = decision == CatchUpDecision.SAVE
    val color =
        when {
            LocalPaperMode.current -> Color.Black
            save -> SwipeToSaveColor
            else -> SwipeToMarkReadColor
        }
    Column(
        // Physical sides: a right swipe's label is at the top left in every language
        horizontalAlignment = if (save) AbsoluteAlignment.Left else AbsoluteAlignment.Right,
        verticalArrangement = Arrangement.spacedBy(14.dp),
        modifier =
            Modifier
                .fillMaxSize()
                .graphicsLayer { alpha = min(0.96f, min(1f, distance() / SWIPE_THRESHOLD_DP) * 1.1f) }
                .background(color)
                .padding(horizontal = 32.dp, vertical = 56.dp)
                .clearAndSetSemantics { },
    ) {
        Box(contentAlignment = Alignment.Center, modifier = Modifier.size(72.dp)) {
            Canvas(Modifier.size(63.dp)) {
                val stroke = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round)
                drawCircle(Color.White.copy(alpha = 0.3f), style = stroke)
                val filled = min(1f, distance() / SWIPE_THRESHOLD_DP)
                if (filled > 0f) drawArc(Color.White, startAngle = -90f, sweepAngle = 360f * filled, useCenter = false, style = stroke)
            }
            Icon(if (save) Icons.Default.Bookmark else Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(34.dp))
        }
        Text(label, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, color = Color.White)
    }
}

@Composable
private fun CatchUpDone(
    saved: Int,
    read: Int,
    backLabel: String,
    onSavedClick: () -> Unit,
    onExit: () -> Unit,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(FeederTokens.Space.md, Alignment.CenterVertically),
        modifier =
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(FeederTokens.Space.xl),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier =
                Modifier
                    .size(80.dp)
                    .background(if (LocalPaperMode.current) Color.Black else SwipeToSaveColor, CircleShape),
        ) {
            Icon(Icons.Default.Check, contentDescription = null, tint = Color.White, modifier = Modifier.size(44.dp))
        }
        Text(
            stringResource(R.string.catch_up_all_done),
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onBackground,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            stringResource(R.string.catch_up_counts, saved, read),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = FeederTokens.Space.md),
        )
        if (saved > 0) {
            Button(onClick = onSavedClick, modifier = Modifier.widthIn(min = 240.dp).heightIn(min = ButtonHeight)) {
                ButtonLabel(Icons.Default.Bookmark, stringResource(R.string.catch_up_open_saved, saved))
            }
        }
        OutlinedButton(onClick = onExit, modifier = Modifier.widthIn(min = 240.dp).heightIn(min = ButtonHeight)) {
            Text(backLabel, style = MaterialTheme.typography.labelLarge)
        }
    }
}

@Composable
private fun CatchUpToast(
    text: String,
    visible: Boolean,
    modifier: Modifier = Modifier,
) {
    val paper = LocalPaperMode.current
    AnimatedVisibility(
        visible = visible,
        enter = if (paper) EnterTransition.None else fadeIn(tween(220)),
        exit = if (paper) ExitTransition.None else fadeOut(tween(220)),
        modifier = modifier.padding(horizontal = 24.dp, vertical = 4.dp),
    ) {
        Surface(
            shape = RoundedCornerShape(FeederTokens.Radius.xl),
            color = MaterialTheme.colorScheme.inverseSurface,
            contentColor = MaterialTheme.colorScheme.inverseOnSurface,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        ) {
            Text(
                text,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
            )
        }
    }
}

/** Back with cards left: they won't come up again, so they can all be marked read in one go. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LeaveSheet(
    count: Int,
    onDismiss: () -> Unit,
    onMarkRead: () -> Unit,
    onLeave: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    fun hideThen(action: () -> Unit) {
        scope.launch { sheetState.hide() }.invokeOnCompletion { action() }
    }
    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState, sheetMaxWidth = 560.dp) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier =
                Modifier
                    .padding(start = 24.dp, end = 24.dp, bottom = 20.dp)
                    .navigationBarsPadding(),
        ) {
            Text(stringResource(R.string.catch_up_leave_title), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
            Text(
                pluralStringResource(R.plurals.catch_up_leave_text, count, count),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Button(onClick = { hideThen(onMarkRead) }, modifier = Modifier.fillMaxWidth().heightIn(min = ButtonHeight)) {
                Text(stringResource(R.string.catch_up_leave_mark, count), style = MaterialTheme.typography.labelLarge)
            }
            TextButton(
                onClick = { hideThen(onLeave) },
                colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurface),
                modifier = Modifier.fillMaxWidth().heightIn(min = ButtonHeight),
            ) {
                Text(stringResource(R.string.catch_up_leave_unread), style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}
