package com.nononsenseapps.feeder.ui.compose.utils

import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import com.nononsenseapps.feeder.ui.compose.theme.LocalTypographySettings

@Composable
fun ProvideScaledText(
    style: TextStyle = LocalTextStyle.current,
    /** false keeps the style as it is (a same-page paragraph: its size is set by the column). */
    enabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    val typographySettings = LocalTypographySettings.current
    if (!enabled) {
        ProvideTextStyle(style, content)
        return
    }

    ProvideTextStyle(
        style.merge(
            TextStyle(
                fontSize = style.fontSize * typographySettings.fontScale,
                lineHeight = style.lineHeight * typographySettings.fontScale,
            ),
        ),
    ) {
        content()
    }
}
