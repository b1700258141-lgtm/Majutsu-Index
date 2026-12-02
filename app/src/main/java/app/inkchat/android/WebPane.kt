package app.inkchat.android

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.webkit.*
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

class WebController {
    var view:WebView?=null
    var url by mutableStateOf("https://www.dzmm.ai/")
    var progress by mutableStateOf(0)
    var error by mutableStateOf("")
    internal var postMedia by mutableStateOf<PostMedia?>(null)
    private var appearanceScript: String? = null
    private var postMediaScript = ""

    fun installPostMedia(web: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(web, "MajutsuPostMedia", postMediaOrigins) { sender, message, origin, mainFrame, reply ->
            if (sender !== view || !mainFrame || origin.toString().trimEnd('/') !in postMediaOrigins) return@addWebMessageListener
            val text = message.data ?: return@addWebMessageListener
            if (text.isEmpty()) {
                postMedia = null
            } else {
                val media = runCatching { parsePostMedia(text, origin, sender.settings.userAgentString) }.getOrNull()
                    ?: return@addWebMessageListener
                val currentPath = Uri.parse(sender.url.orEmpty()).path.orEmpty()
                if (currentPath.startsWith("/post/") &&
                    currentPath.substringBefore("/media/").trimEnd('/') != media.post.path) return@addWebMessageListener
                postMedia = media
                media.post.path?.let(reply::postMessage)
            }
        }
        postMediaScript = web.context.assets.open("post-media.js").bufferedReader().use { it.readText() }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, postMediaScript, postMediaOrigins)
        }
    }

    fun style() {
        val web = view ?: return
        val page = Uri.parse(web.url.orEmpty())
        if (page.scheme != "https" || page.host !in listOf("www.dzmm.ai", "dzmm.ai")) return
        val script = appearanceScript ?: run {
            val assets = web.context.assets
            val css = assets.open("chat-appearance.css").bufferedReader().use { it.readText() }
            val forum = assets.open("forum.js").bufferedReader().use { it.readText() }
            val js = assets.open("telegram.js").bufferedReader().use { it.readText() }
            "window.inkChatCss=${JSONObject.quote(css)};\n$forum\n$js".also { appearanceScript = it }
        }
        web.evaluateJavascript("$postMediaScript\n$script\nwindow.inkChatPostMedia?.refresh(true)", null)
    }

    fun closePostMedia() {
        postMedia = null
        val web = view ?: return
        web.evaluateJavascript("Boolean(window.inkChatPostMedia?.close())") { closed ->
            if (closed != "true" && web.canGoBack()) web.goBack()
        }
    }

    fun back(finish: () -> Unit) {
        val web = view ?: return finish()
        if (postMedia != null) return closePostMedia()
        web.evaluateJavascript("Boolean(window.inkChatForum?.dismiss() || window.inkChatAppearance?.dismiss())") { closed ->
            if (closed != "true") {
                if (web.canGoBack()) web.goBack() else finish()
            }
        }
    }


}
@SuppressLint("SetJavaScriptEnabled")
@Composable fun WebPane(
    controller: WebController,
    onAudio: (PermissionRequest) -> Unit,
    onAudioCancelled: (PermissionRequest) -> Unit,
    onChooser: (ValueCallback<Array<Uri>>, Intent) -> Unit
) {
    val context=LocalContext.current
    fun openBrowser(uri: Uri) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
            .onFailure { controller.error = "无法打开系统浏览器。" }
    }
    fun exportInBrowser(current: String?) {
        val page = Uri.parse(current.orEmpty())
        if (page.scheme != "https" || page.host !in listOf("www.dzmm.ai", "dzmm.ai") ||
            page.path?.trimEnd('/') != "/chat") return
        val conversation = page.getQueryParameter("c")
        val target = Uri.Builder().scheme("https").authority(page.host).path("/chat")
        if (!conversation.isNullOrBlank()) target.appendQueryParameter("c", conversation)
        openBrowser(target.build())
    }
    val snackbar = remember { SnackbarHostState() }
    BackHandler {
        controller.back { (context as? android.app.Activity)?.finish() }
    }
    LaunchedEffect(controller.error) {
        val message = controller.error
        if (message.isNotBlank()) {
            val retry = message.startsWith("网页加载失败")
            if (snackbar.showSnackbar(message, if (retry) "重试" else null) == SnackbarResult.ActionPerformed) {
                controller.view?.reload()
            }
            if (controller.error == message) controller.error = ""
        }
    }
    Box(Modifier.fillMaxSize()) {
        AndroidView(modifier=Modifier.fillMaxSize(),factory={ctx -> WebView(ctx).apply {
            controller.view=this
            setBackgroundColor(ctx.getColor(R.color.edge_background))
            settings.javaScriptEnabled=true;settings.domStorageEnabled=true;settings.useWideViewPort=true;settings.loadWithOverviewMode=true
            settings.allowFileAccess=false;settings.allowContentAccess=false;settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
            CookieManager.getInstance().setAcceptCookie(true)
            webViewClient=object:WebViewClient(){
                override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest):Boolean {
                    val u=r.url
                    if (u.scheme == "inkchat-browser") {
                        if (r.isForMainFrame && r.hasGesture() && u.host == "export") exportInBrowser(v.url)
                        return true
                    }
                    if(u.scheme=="https" && (u.host=="www.dzmm.ai"||u.host=="dzmm.ai"))return false
                    if(u.scheme in listOf("https","http","mailto","tg")) runCatching{context.startActivity(Intent(Intent.ACTION_VIEW,u))}
                    return true
                }
                override fun onPageStarted(v:WebView,url:String,icon:android.graphics.Bitmap?){
                    controller.url=url
                    controller.error=""
                    controller.postMedia=null
                }
                override fun onPageFinished(v:WebView,url:String){controller.url=url;controller.style();CookieManager.getInstance().flush()}
                override fun doUpdateVisitedHistory(v:WebView,url:String,reload:Boolean){controller.url=url;controller.style()}
                override fun onReceivedError(v:WebView,r:WebResourceRequest,e:WebResourceError){if(r.isForMainFrame)controller.error="网页加载失败：${e.description}"}
            }
            webChromeClient=object:WebChromeClient(){
                override fun onProgressChanged(v:WebView,p:Int){controller.progress=p}
                override fun onShowFileChooser(v:WebView,callback:ValueCallback<Array<Uri>>,params:FileChooserParams):Boolean {
                    onChooser(callback, params.createIntent().apply {
                        if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    })
                    return true
                }
                override fun onPermissionRequest(request: PermissionRequest) {
                    val origin = request.origin
                    if (origin.scheme == "https" && origin.host in listOf("www.dzmm.ai", "dzmm.ai") &&
                        request.resources.contentEquals(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))) onAudio(request)
                    else request.deny()
                }
                override fun onPermissionRequestCanceled(request: PermissionRequest) { onAudioCancelled(request) }
                override fun onCreateWindow(v:WebView,dialog:Boolean,userGesture:Boolean,result:android.os.Message):Boolean{return false}
            }
            setDownloadListener { url,_,_,_,_ ->
                when {
                    url.startsWith("https://") -> openBrowser(Uri.parse(url))
                    url.startsWith("blob:") -> exportInBrowser(this.url)
                    else -> controller.error = "此下载格式请在浏览器中处理。"
                }
            }
            controller.installPostMedia(this)
            loadUrl(controller.url)
        }}, onReset=null, onRelease={controller.view=null;it.destroy()})
        if (controller.progress in 1..99) {
            LinearProgressIndicator(
                progress = { controller.progress / 100f },
                modifier = Modifier.fillMaxWidth().align(androidx.compose.ui.Alignment.TopCenter)
            )
        }
        SnackbarHost(
            hostState = snackbar,
            modifier = Modifier.align(androidx.compose.ui.Alignment.TopCenter).padding(8.dp)
        )
        controller.postMedia?.let { media ->
            key(media.post) { PostMediaViewer(media, controller::closePostMedia, ::openBrowser) }
        }
    }
}
