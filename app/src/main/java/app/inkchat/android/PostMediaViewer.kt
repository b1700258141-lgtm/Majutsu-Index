package app.inkchat.android

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.webkit.CookieManager
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import java.io.ByteArrayOutputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

internal val postMediaOrigins = setOf("https://www.dzmm.ai", "https://dzmm.ai")
private val postPath = Regex("/post/[a-zA-Z0-9_-]+")
private const val maxImageBytes = 24 * 1024 * 1024
private const val maxDecodedEdge = 2560

internal data class PostMedia(
    val post: Uri,
    val initialIndex: Int,
    val images: List<List<String>>,
    val userAgent: String
) {
    fun page(index: Int): Uri = post.buildUpon().appendPath("media").appendPath((index + 1).toString()).build()
}

private fun allowedImage(uri: Uri): Boolean {
    val host = uri.host ?: return false
    return uri.scheme == "https" && uri.userInfo == null && uri.port in listOf(-1, 443) &&
        (host == "dzmm.ai" || host.endsWith(".dzmm.ai") ||
            host == "pxlorbit.com" || host.endsWith(".pxlorbit.com"))
}

internal fun parsePostMedia(message: String, origin: Uri, userAgent: String): PostMedia? {
    if (message.length > 384_000) return null
    val json = JSONObject(message)
    val path = json.optString("post").takeIf(postPath::matches) ?: return null
    val entries = json.optJSONArray("images") ?: return null
    if (entries.length() !in 1..150) return null
    val images = List(entries.length()) { index ->
        val urls = entries.optJSONArray(index)
        List(minOf(urls?.length() ?: 0, 2)) { urls?.optString(it).orEmpty() }
            .filter { it.length <= 8192 && allowedImage(Uri.parse(it)) }
            .distinct()
    }
    val post = origin.buildUpon().path(path).clearQuery().fragment(null).build()
    return PostMedia(post, json.optInt("index").coerceIn(images.indices), images, userAgent)
}

private fun readImage(address: String, media: PostMedia): ByteArray? {
    var url = URL(address)
    repeat(4) {
        val uri = Uri.parse(url.toString())
        if (!allowedImage(uri)) return null
        val connection = url.openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 7_000
            connection.readTimeout = 8_000
            connection.setRequestProperty("User-Agent", media.userAgent)
            connection.setRequestProperty("Referer", "${media.post.scheme}://${media.post.host}/")
            connection.setRequestProperty("Accept", "image/webp,image/jpeg,image/png,image/*;q=0.8")
            if (uri.host == "www.dzmm.ai" || uri.host == "dzmm.ai") {
                CookieManager.getInstance().getCookie(uri.toString())?.let {
                    connection.setRequestProperty("Cookie", it)
                }
            }
            val response = connection.responseCode
            if (response in 300..399) {
                url = URL(url, connection.getHeaderField("Location") ?: return null)
            } else {
                if (response != 200 || connection.contentLengthLong > maxImageBytes ||
                    connection.contentType?.substringBefore(';')?.lowercase()?.startsWith("image/") != true) return null
                return connection.inputStream.use { input ->
                    val bytes = ByteArrayOutputStream()
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        if (count > maxImageBytes - bytes.size()) return null
                        bytes.write(buffer, 0, count)
                    }
                    bytes.toByteArray()
                }
            }
        } finally {
            connection.disconnect()
        }
    }
    return null
}

private suspend fun loadBitmap(media: PostMedia, candidates: List<String>): Bitmap? =
    withContext(Dispatchers.IO) {
        candidates.firstNotNullOfOrNull { address ->
            val bytes = runCatching { readImage(address, media) }.getOrNull() ?: return@firstNotNullOfOrNull null
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            var sample = 1
            val edge = maxOf(bounds.outWidth, bounds.outHeight)
            while (edge / sample > maxDecodedEdge) sample *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        }
    }

@Composable
internal fun PostMediaViewer(media: PostMedia, onClose: () -> Unit, openBrowser: (Uri) -> Unit) {
    val pager = rememberPagerState(initialPage = media.initialIndex) { media.images.size }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().background(Color(0xff090909))) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            TextButton(onClick = onClose) { Text("‹ 返回", color = Color.White) }
            Text("${pager.currentPage + 1} / ${media.images.size}", color = Color.White)
        }
        HorizontalPager(state = pager, modifier = Modifier.weight(1f).fillMaxWidth()) { index ->
            PostMediaPage(media, index, openBrowser)
        }
        if (media.images.size > 1) {
            Row(
                Modifier.fillMaxWidth().padding(bottom = 6.dp),
                horizontalArrangement = Arrangement.SpaceEvenly
            ) {
                TextButton(
                    enabled = pager.canScrollBackward,
                    onClick = { scope.launch { pager.animateScrollToPage(pager.currentPage - 1) } }
                ) { Text("‹ 上一张") }
                TextButton(
                    enabled = pager.canScrollForward,
                    onClick = { scope.launch { pager.animateScrollToPage(pager.currentPage + 1) } }
                ) { Text("下一张 ›") }
            }
        }
    }
}

@Composable
private fun PostMediaPage(media: PostMedia, index: Int, openBrowser: (Uri) -> Unit) {
    val urls = media.images[index]
    var retry by remember { mutableIntStateOf(0) }
    var bitmap by remember(urls, retry) { mutableStateOf<Bitmap?>(null) }
    var loading by remember(urls, retry) { mutableStateOf(urls.isNotEmpty()) }
    LaunchedEffect(urls, retry) {
        if (urls.isNotEmpty()) {
            bitmap = loadBitmap(media, urls)
            loading = false
        }
    }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        val image = bitmap
        if (image != null) {
            ZoomablePhoto(image)
        } else {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                if (loading) {
                    CircularProgressIndicator(Modifier.size(32.dp))
                } else {
                    Text(if (urls.isEmpty()) "网页尚未提供可用的图片地址" else "图片加载失败", color = Color.White)
                    if (urls.isNotEmpty()) TextButton(onClick = { retry++ }) { Text("重试") }
                }
                TextButton(onClick = { openBrowser(media.page(index)) }) { Text("在浏览器查看") }
            }
        }
    }
}

@Composable
@OptIn(ExperimentalFoundationApi::class)
private fun ZoomablePhoto(bitmap: Bitmap) {
    var scale by remember(bitmap) { mutableFloatStateOf(1f) }
    var offset by remember(bitmap) { mutableStateOf(Offset.Zero) }
    val image = remember(bitmap) { bitmap.asImageBitmap() }
    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds()) {
        val density = LocalDensity.current
        val width = with(density) { maxWidth.toPx() }
        val height = with(density) { maxHeight.toPx() }
        val ratio = minOf(width / bitmap.width, height / bitmap.height)
        val gestures = rememberTransformableState { zoom, pan, _ ->
            scale = (scale * zoom).coerceIn(1f, 4f)
            val maxX = ((bitmap.width * ratio * scale - width) / 2).coerceAtLeast(0f)
            val maxY = ((bitmap.height * ratio * scale - height) / 2).coerceAtLeast(0f)
            offset = Offset(
                (offset.x + pan.x).coerceIn(-maxX, maxX),
                (offset.y + pan.y).coerceIn(-maxY, maxY)
            )
        }
        Image(
            image, contentDescription = "论坛图片", contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize().transformable(gestures, canPan = { scale > 1f })
                .graphicsLayer {
                    scaleX = scale
                    scaleY = scale
                    translationX = offset.x
                    translationY = offset.y
                }
        )
    }
}
